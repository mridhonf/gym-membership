const url = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceRole || url.includes('YOUR_PROJECT_REF') || serviceRole.includes('YOUR_SERVICE_ROLE_KEY')) {
  console.error('Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di file .env terlebih dahulu.');
  process.exit(1);
}

const headers = {
  apikey: serviceRole,
  Authorization: `Bearer ${serviceRole}`,
  'Content-Type': 'application/json'
};

async function request(path, { method = 'GET', body, extraHeaders = {} } = {}) {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: { ...headers, ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const message = data?.msg || data?.message || data?.error_description || data?.error || text || `HTTP ${response.status}`;
    throw new Error(`${method} ${path}: ${message}`);
  }
  return { data, response };
}

async function findUserByEmail(email) {
  for (let page = 1; page <= 10; page += 1) {
    const { data } = await request(`/auth/v1/admin/users?page=${page}&per_page=100`);
    const users = data?.users || [];
    const found = users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (found) return found;
    if (users.length < 100) break;
  }
  return null;
}

async function ensureAuthUser({ email, password, fullName, role, phone, memberCode }) {
  let user = await findUserByEmail(email);
  const userMetadata = { full_name: fullName, role, phone, member_code: memberCode || '' };
  if (!user) {
    const { data } = await request('/auth/v1/admin/users', {
      method: 'POST',
      body: { email, password, email_confirm: true, user_metadata: userMetadata }
    });
    user = data;
  } else {
    const { data } = await request(`/auth/v1/admin/users/${user.id}`, {
      method: 'PUT',
      body: { password, email_confirm: true, user_metadata: userMetadata }
    });
    user = data;
  }

  const profilePayload = {
    id: user.id,
    role,
    full_name: fullName,
    email,
    phone,
    updated_at: new Date().toISOString()
  };
  if (memberCode) profilePayload.member_code = memberCode;
  await request('/rest/v1/profiles?on_conflict=id', {
    method: 'POST',
    extraHeaders: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: profilePayload
  });
  return user;
}

function addMonthsClamped(date, months) {
  const source = new Date(date);
  const day = source.getUTCDate();
  const target = new Date(Date.UTC(
    source.getUTCFullYear(), source.getUTCMonth() + months, 1,
    source.getUTCHours(), source.getUTCMinutes(), source.getUTCSeconds(), source.getUTCMilliseconds()
  ));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

async function main() {
  const { data: plans } = await request('/rest/v1/plans?select=*&is_active=eq.true&order=id.asc');
  if (!plans?.length) throw new Error('Tabel plans kosong. Jalankan migration Supabase terlebih dahulu.');
  const oneMonth = plans.find((plan) => plan.name === '1 Bulan') || plans[0];
  const threeMonth = plans.find((plan) => plan.name === '3 Bulan') || plans[0];

  const adminUser = await ensureAuthUser({
    email: 'admin@ironhub.test', password: 'Admin123!', fullName: 'Admin Iron Hub', role: 'admin', phone: '081200000001'
  });
  const activeUser = await ensureAuthUser({
    email: 'member@ironhub.test', password: 'Member123!', fullName: 'Alex Brandon', role: 'member', phone: '081200000002'
  });
  const expiredUser = await ensureAuthUser({
    email: 'expired@ironhub.test', password: 'Member123!', fullName: 'Raka Pratama', role: 'member', phone: '081200000003'
  });

  const now = new Date();
  const activeStart = new Date(now.getTime() - 36 * 86400000);
  const activeEnd = new Date(now.getTime() + 24 * 86400000);
  const expiredEnd = new Date(now.getTime() - 75 * 86400000);
  const expiredStart = addMonthsClamped(expiredEnd, -1);

  for (const membership of [
    { user_id: activeUser.id, plan_id: threeMonth.id, start_date: activeStart.toISOString(), end_date: activeEnd.toISOString(), status: 'active', updated_at: now.toISOString() },
    { user_id: expiredUser.id, plan_id: oneMonth.id, start_date: expiredStart.toISOString(), end_date: expiredEnd.toISOString(), status: 'expired', updated_at: now.toISOString() }
  ]) {
    await request('/rest/v1/memberships?on_conflict=user_id', {
      method: 'POST',
      extraHeaders: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: membership
    });
  }

  const { data: existingCheckins } = await request(`/rest/v1/checkins?select=id&user_id=eq.${activeUser.id}&limit=1`);
  if (!existingCheckins?.length) {
    const rows = [1, 3, 6, 8, 11].map((daysAgo) => {
      const checkin = new Date(now.getTime() - daysAgo * 86400000);
      checkin.setHours(18, 30, 0, 0);
      const checkout = new Date(checkin.getTime() + 90 * 60 * 1000);
      return {
        user_id: activeUser.id,
        checkin_at: checkin.toISOString(),
        checkout_at: checkout.toISOString(),
        auto_checkout_at: checkout.toISOString(),
        checkout_method: 'manual',
        source: 'qr'
      };
    });
    await request('/rest/v1/checkins', { method: 'POST', extraHeaders: { Prefer: 'return=minimal' }, body: rows });
  }

  console.log('Demo users siap:');
  console.log('Admin          : admin@ironhub.test / Admin123!');
  console.log('Member aktif   : member@ironhub.test / Member123!');
  console.log('Member expired : expired@ironhub.test / Member123!');
  console.log(`Auth IDs: admin=${adminUser.id}, active=${activeUser.id}, expired=${expiredUser.id}`);
}

main().catch((error) => {
  console.error('Seed gagal:', error?.message || error);
  process.exit(1);
});
