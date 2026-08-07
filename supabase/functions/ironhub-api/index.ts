import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';

function defaultKeyFromJson(name: string) {
  try {
    const parsed = JSON.parse(Deno.env.get(name) || '{}');
    return String(parsed.default || Object.values(parsed)[0] || '');
  } catch {
    return '';
  }
}

// Supabase hosted functions expose both the newer key dictionaries and legacy keys.
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || defaultKeyFromJson('SUPABASE_PUBLISHABLE_KEYS');
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || defaultKeyFromJson('SUPABASE_SECRET_KEYS');
const CHECKIN_TOKEN = Deno.env.get('GYM_CHECKIN_TOKEN') || 'IRON-HUB-CHECKIN-2026';
const PUBLIC_APP_URL = String(Deno.env.get('PUBLIC_APP_URL') || '').replace(/\/$/, '');
const GYM_UTC_OFFSET = Number(Deno.env.get('GYM_UTC_OFFSET') || 7);

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS'
};

class ApiError extends Error {
  status: number;
  data?: Record<string, unknown>;
  constructor(status: number, message: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' }
  });
}

function cleanText(value: unknown, max = 120) {
  return String(value ?? '').trim().slice(0, max);
}

async function bodyJson(req: Request) {
  try { return await req.json(); } catch { return {}; }
}

function publicUser(row: any) {
  if (!row) return null;
  return {
    id: row.id,
    memberCode: row.member_code,
    role: row.role,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    avatarUrl: row.avatar_url,
    createdAt: row.created_at
  };
}

function durationLabel(plan: any) {
  const value = Math.max(1, Number(plan?.duration_value || plan?.duration_months || 1));
  const unit = plan?.duration_unit || 'months';
  const labels: Record<string, string> = { days: 'hari', weeks: 'minggu', months: 'bulan' };
  return `${value} ${labels[unit] || 'bulan'}`;
}

function serializePlan(row: any) {
  return {
    id: row.id,
    name: row.name,
    category: row.category || 'Reguler',
    durationMonths: Number(row.duration_months || 1),
    durationValue: Number(row.duration_value || row.duration_months || 1),
    durationUnit: row.duration_unit || 'months',
    durationLabel: durationLabel(row),
    price: Number(row.price || 0),
    description: row.description || '',
    benefits: Array.isArray(row.benefits) ? row.benefits : [],
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function daysRemaining(endDate: string) {
  const diff = new Date(endDate).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 86400000));
}

function inactiveDays(endDate: string) {
  if (!endDate) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(endDate).getTime()) / 86400000));
}

function membershipStatus(row: any) {
  if (!row) return 'none';
  if (row.status === 'suspended') return 'suspended';
  return new Date(row.end_date).getTime() >= Date.now() ? 'active' : 'expired';
}

async function membershipForUser(userId: string) {
  const { data, error } = await admin
    .from('memberships')
    .select('*, plans(id,name,category,duration_months,duration_value,duration_unit,price)')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  if (!data) return null;
  const plan: any = data.plans || null;
  const status = membershipStatus(data);
  const nonActiveDays = status === 'expired' ? inactiveDays(data.end_date) : 0;
  return {
    id: data.id,
    planId: data.plan_id,
    planName: plan?.name || null,
    planCategory: plan?.category || 'Reguler',
    durationValue: Number(plan?.duration_value || plan?.duration_months || 1),
    durationUnit: plan?.duration_unit || 'months',
    startDate: data.start_date,
    endDate: data.end_date,
    status,
    daysRemaining: daysRemaining(data.end_date),
    inactiveDays: nonActiveDays,
    deletionRecommended: nonActiveDays >= 60,
    updatedAt: data.updated_at
  };
}

function addMonthsClamped(date: Date, months: number) {
  const source = new Date(date);
  const day = source.getUTCDate();
  const target = new Date(Date.UTC(
    source.getUTCFullYear(),
    source.getUTCMonth() + months,
    1,
    source.getUTCHours(),
    source.getUTCMinutes(),
    source.getUTCSeconds(),
    source.getUTCMilliseconds()
  ));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

function addPlanDuration(date: Date, plan: any) {
  const value = Math.max(1, Number(plan.duration_value || plan.duration_months || 1));
  const unit = ['days', 'weeks', 'months'].includes(plan.duration_unit) ? plan.duration_unit : 'months';
  if (unit === 'months') return addMonthsClamped(date, value);
  return new Date(date.getTime() + value * (unit === 'weeks' ? 7 : 1) * 86400000);
}

async function extendMembership(userId: string, planId: number, startMode = 'append') {
  const { data: plan, error: planError } = await admin.from('plans').select('*').eq('id', planId).eq('is_active', true).maybeSingle();
  if (planError) throw new ApiError(500, planError.message);
  if (!plan) throw new ApiError(404, 'Paket membership tidak ditemukan.');

  const { data: current, error: currentError } = await admin.from('memberships').select('*').eq('user_id', userId).maybeSingle();
  if (currentError) throw new ApiError(500, currentError.message);

  const now = new Date();
  let base = now;
  if (startMode === 'append' && current && new Date(current.end_date).getTime() > now.getTime()) {
    base = new Date(current.end_date);
  }
  const end = addPlanDuration(base, plan);
  const payload = {
    user_id: userId,
    plan_id: plan.id,
    start_date: current?.start_date || now.toISOString(),
    end_date: end.toISOString(),
    status: 'active',
    updated_at: now.toISOString()
  };
  const { error } = await admin.from('memberships').upsert(payload, { onConflict: 'user_id' });
  if (error) throw new ApiError(500, error.message);
  return membershipForUser(userId);
}

function serializeCheckin(row: any) {
  const active = new Date(row.checkout_at).getTime() > Date.now();
  const checkoutMethod = row.checkout_method || 'auto';
  const profile = row.profiles || null;
  return {
    id: row.id,
    userId: row.user_id,
    memberName: row.full_name || profile?.full_name || undefined,
    memberCode: row.member_code || profile?.member_code || undefined,
    checkinAt: row.checkin_at,
    checkoutAt: row.checkout_at,
    autoCheckoutAt: row.auto_checkout_at || row.checkout_at,
    checkoutMethod,
    status: active ? 'inside' : checkoutMethod === 'manual' ? 'checked_out' : 'auto_checked_out',
    isInside: active,
    source: row.source
  };
}

async function getSetting(key: string, fallback: string) {
  const { data, error } = await admin.from('gym_settings').select('value').eq('key', key).maybeSingle();
  if (error) throw new ApiError(500, error.message);
  return data?.value ?? fallback;
}

async function occupancySnapshot() {
  const now = new Date().toISOString();
  const { count, error } = await admin.from('checkins').select('id', { count: 'exact', head: true }).gt('checkout_at', now);
  if (error) throw new ApiError(500, error.message);
  const current = Number(count || 0);
  const capacity = Math.max(1, Number(await getSetting('gym_capacity', '40')) || 40);
  const percent = Math.min(100, Math.round((current / capacity) * 100));
  let label = 'Sepi';
  let level = 'quiet';
  if (percent >= 100) { label = 'Penuh'; level = 'full'; }
  else if (percent >= 80) { label = 'Hampir penuh'; level = 'busy'; }
  else if (percent >= 50) { label = 'Cukup ramai'; level = 'moderate'; }
  return { current, capacity, available: Math.max(0, capacity - current), percent, label, level, updatedAt: now };
}

function localRange(period: 'month' | 'day', date = new Date()) {
  const offsetMs = GYM_UTC_OFFSET * 60 * 60 * 1000;
  const shifted = new Date(date.getTime() + offsetMs);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const startShifted = period === 'month' ? Date.UTC(year, month, 1) : Date.UTC(year, month, day);
  const endShifted = period === 'month' ? Date.UTC(year, month + 1, 1) : startShifted + 86400000;
  return {
    start: new Date(startShifted - offsetMs).toISOString(),
    end: new Date(endShifted - offsetMs).toISOString()
  };
}

async function ensureMemberSystemNotifications(userId: string) {
  const membership = await membershipForUser(userId);
  if (!membership) return;
  const now = new Date().toISOString();
  await admin.from('notifications').update({ is_active: false }).eq('user_id', userId).like('notification_key', 'membership-%');

  let payload: any = null;
  if (membership.status === 'expired') {
    payload = {
      audience: 'specific', user_id: userId, type: 'billing', title: 'Membership Sudah Habis',
      message: `Masa aktif membership kamu sudah berakhir ${membership.inactiveDays} hari lalu. Perpanjang paket agar bisa check-in kembali.`,
      scheduled_at: now, created_at: now, created_by: null, is_active: true,
      notification_key: `membership-expired-${userId}-${membership.endDate}`
    };
  } else if (membership.status === 'active' && membership.daysRemaining <= 7) {
    payload = {
      audience: 'specific', user_id: userId, type: 'billing', title: 'Membership Segera Berakhir',
      message: `Membership kamu tersisa ${membership.daysRemaining} hari. Lakukan perpanjangan agar jadwal latihan tidak terputus.`,
      scheduled_at: now, created_at: now, created_by: null, is_active: true,
      notification_key: `membership-due-${userId}-${membership.endDate}`
    };
  }
  if (payload) {
    const { error } = await admin.from('notifications').upsert(payload, { onConflict: 'notification_key' });
    if (error) throw new ApiError(500, error.message);
  }
}

function serializeNotification(row: any) {
  return {
    id: row.id,
    audience: row.audience,
    userId: row.user_id,
    memberName: row.member_name || row.profiles?.full_name || null,
    type: row.type,
    title: row.title,
    message: row.message,
    scheduledAt: row.scheduled_at,
    createdAt: row.created_at,
    isActive: Boolean(row.is_active),
    isRead: Boolean(row.read_at),
    readAt: row.read_at || null
  };
}

async function signedProof(path: string | null) {
  if (!path) return null;
  const { data, error } = await admin.storage.from('payment-proofs').createSignedUrl(path, 60 * 30);
  if (error) return null;
  return data.signedUrl;
}

async function authenticated(req: Request, requiredRole?: 'admin' | 'member') {
  const raw = req.headers.get('authorization') || '';
  const token = raw.startsWith('Bearer ') ? raw.slice(7) : '';
  if (!token) throw new ApiError(401, 'Silakan login terlebih dahulu.');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new ApiError(401, 'Sesi login tidak valid atau sudah berakhir.');
  const { data: profile, error: profileError } = await admin.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
  if (profileError) throw new ApiError(500, profileError.message);
  if (!profile) throw new ApiError(401, 'Profil akun tidak ditemukan.');
  if (requiredRole && profile.role !== requiredRole) throw new ApiError(403, 'Akses ditolak.');
  return { authUser: data.user, profile, token };
}

function extensionFromFile(file: File) {
  const map: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf'
  };
  return map[file.type] || 'bin';
}

async function countQuery(table: string, apply?: (query: any) => any) {
  let query: any = admin.from(table).select('id', { count: 'exact', head: true });
  if (apply) query = apply(query);
  const { count, error } = await query;
  if (error) throw new ApiError(500, error.message);
  return Number(count || 0);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    const marker = '/ironhub-api';
    const markerIndex = url.pathname.indexOf(marker);
    const route = markerIndex >= 0 ? (url.pathname.slice(markerIndex + marker.length) || '/') : url.pathname;
    const method = req.method.toUpperCase();

    if (route === '/api/health' && method === 'GET') {
      return json({ status: 'ok', time: new Date().toISOString(), backend: 'supabase-edge-functions' });
    }

    if (route === '/api/auth/login' && method === 'POST') {
      const body: any = await bodyJson(req);
      const email = cleanText(body.email, 180).toLowerCase();
      const password = String(body.password || '');
      const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await authClient.auth.signInWithPassword({ email, password });
      if (error || !data.session || !data.user) throw new ApiError(401, 'Email atau password salah.');
      const { data: profile, error: profileError } = await admin.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
      if (profileError || !profile) throw new ApiError(401, 'Profil akun tidak ditemukan.');
      return json({ token: data.session.access_token, refreshToken: data.session.refresh_token, user: publicUser(profile) });
    }

    if (route === '/api/auth/refresh' && method === 'POST') {
      const body: any = await bodyJson(req);
      const refreshToken = String(body.refreshToken || '');
      if (!refreshToken) throw new ApiError(401, 'Refresh token tidak tersedia.');
      const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await authClient.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data.session) throw new ApiError(401, 'Sesi login sudah berakhir. Silakan login kembali.');
      return json({ token: data.session.access_token, refreshToken: data.session.refresh_token });
    }

    if (route === '/api/me' && method === 'GET') {
      const { profile } = await authenticated(req);
      return json({ user: publicUser(profile), membership: profile.role === 'member' ? await membershipForUser(profile.id) : null });
    }

    if (route === '/api/plans' && method === 'GET') {
      await authenticated(req);
      const { data, error } = await admin.from('plans').select('*').eq('is_active', true).order('category').order('duration_value').order('price');
      if (error) throw new ApiError(500, error.message);
      return json({ plans: (data || []).map(serializePlan) });
    }

    if (route === '/api/member/profile' && method === 'PATCH') {
      const { profile } = await authenticated(req, 'member');
      const body: any = await bodyJson(req);
      const fullName = cleanText(body.fullName, 120);
      const email = cleanText(body.email, 180).toLowerCase();
      const phone = cleanText(body.phone, 40) || null;
      if (fullName.length < 2) throw new ApiError(400, 'Nama lengkap minimal 2 karakter.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Format email tidak valid.');
      const { data: emailOwner } = await admin.from('profiles').select('id').eq('email', email).neq('id', profile.id).maybeSingle();
      if (emailOwner) throw new ApiError(409, 'Email sudah digunakan akun lain.');
      const { error: authError } = await admin.auth.admin.updateUserById(profile.id, {
        email,
        email_confirm: true,
        user_metadata: { full_name: fullName, role: 'member', member_code: profile.member_code, phone }
      } as any);
      if (authError) throw new ApiError(400, authError.message);
      const { data: fresh, error } = await admin.from('profiles').update({ full_name: fullName, email, phone, updated_at: new Date().toISOString() }).eq('id', profile.id).select('*').single();
      if (error) throw new ApiError(500, error.message);
      return json({ message: 'Profil berhasil diperbarui.', user: publicUser(fresh) });
    }

    if (route === '/api/member/profile/avatar' && method === 'POST') {
      const { profile } = await authenticated(req, 'member');
      const form = await req.formData();
      const file = form.get('avatar');
      if (!(file instanceof File)) throw new ApiError(400, 'Foto tidak ditemukan.');
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new ApiError(400, 'Foto profil harus JPG, PNG, atau WEBP.');
      if (file.size > 3 * 1024 * 1024) throw new ApiError(400, 'Foto profil maksimal 3 MB.');
      const path = `${profile.id}/avatar-${crypto.randomUUID()}.${extensionFromFile(file)}`;
      const { error: uploadError } = await admin.storage.from('avatars').upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw new ApiError(500, uploadError.message);
      const { data: publicData } = admin.storage.from('avatars').getPublicUrl(path);
      if (profile.avatar_path) await admin.storage.from('avatars').remove([profile.avatar_path]);
      const { data: fresh, error } = await admin.from('profiles').update({ avatar_url: publicData.publicUrl, avatar_path: path, updated_at: new Date().toISOString() }).eq('id', profile.id).select('*').single();
      if (error) throw new ApiError(500, error.message);
      return json({ message: 'Foto profil berhasil diperbarui.', user: publicUser(fresh) });
    }

    if (route === '/api/member/dashboard' && method === 'GET') {
      const { profile } = await authenticated(req, 'member');
      const membership = await membershipForUser(profile.id);
      const { data: recent, error: recentError } = await admin.from('checkins').select('*').eq('user_id', profile.id).order('checkin_at', { ascending: false }).limit(5);
      if (recentError) throw new ApiError(500, recentError.message);
      const totalVisits = await countQuery('checkins', (q) => q.eq('user_id', profile.id));
      const range = localRange('month');
      const thisMonth = await countQuery('checkins', (q) => q.eq('user_id', profile.id).gte('checkin_at', range.start).lt('checkin_at', range.end));
      const { data: activeSession, error: activeError } = await admin.from('checkins').select('*').eq('user_id', profile.id).gt('checkout_at', new Date().toISOString()).order('checkin_at', { ascending: false }).limit(1).maybeSingle();
      if (activeError) throw new ApiError(500, activeError.message);
      return json({
        user: publicUser(profile),
        membership,
        occupancy: await occupancySnapshot(),
        stats: { totalVisits, thisMonth },
        activeSession: activeSession ? serializeCheckin(activeSession) : null,
        recentCheckins: (recent || []).map(serializeCheckin)
      });
    }

    if (route === '/api/member/checkins' && method === 'GET') {
      const { profile } = await authenticated(req, 'member');
      const { data, error } = await admin.from('checkins').select('*').eq('user_id', profile.id).order('checkin_at', { ascending: false }).limit(100);
      if (error) throw new ApiError(500, error.message);
      return json({ checkins: (data || []).map(serializeCheckin) });
    }

    if (route === '/api/member/checkins' && method === 'POST') {
      const { profile } = await authenticated(req, 'member');
      const body: any = await bodyJson(req);
      if (String(body.token || '') !== CHECKIN_TOKEN) throw new ApiError(400, 'QR check-in tidak valid.');
      const membership = await membershipForUser(profile.id);
      if (!membership || membership.status !== 'active') throw new ApiError(403, 'Membership tidak aktif. Silakan perpanjang terlebih dahulu.');
      const now = new Date();
      const { data: current, error: currentError } = await admin.from('checkins').select('*').eq('user_id', profile.id).gt('checkout_at', now.toISOString()).order('checkin_at', { ascending: false }).limit(1).maybeSingle();
      if (currentError) throw new ApiError(500, currentError.message);
      if (current) throw new ApiError(409, 'Kamu masih tercatat berada di gym.', { checkin: serializeCheckin(current) });
      const occupancy = await occupancySnapshot();
      if (occupancy.current >= occupancy.capacity) throw new ApiError(409, 'Gym sedang penuh. Coba check-in kembali saat ada slot tersedia.');
      const checkout = new Date(now.getTime() + 12 * 60 * 60 * 1000);
      const { data: created, error } = await admin.from('checkins').insert({
        user_id: profile.id,
        checkin_at: now.toISOString(),
        checkout_at: checkout.toISOString(),
        auto_checkout_at: checkout.toISOString(),
        checkout_method: 'auto',
        source: 'qr'
      }).select('*').single();
      if (error) throw new ApiError(500, error.message);
      return json({ message: 'Check-in berhasil. Jangan lupa checkout saat selesai latihan.', checkin: serializeCheckin(created) }, 201);
    }

    const checkoutMatch = route.match(/^\/api\/member\/checkins\/(\d+)\/checkout$/);
    if (checkoutMatch && method === 'POST') {
      const { profile } = await authenticated(req, 'member');
      const id = Number(checkoutMatch[1]);
      const { data: session, error } = await admin.from('checkins').select('*').eq('id', id).eq('user_id', profile.id).maybeSingle();
      if (error) throw new ApiError(500, error.message);
      if (!session) throw new ApiError(404, 'Sesi check-in tidak ditemukan.');
      const now = new Date();
      if (new Date(session.checkout_at).getTime() <= now.getTime()) {
        const completed = serializeCheckin(session);
        throw new ApiError(409, completed.checkoutMethod === 'manual' ? 'Sesi ini sudah di-checkout.' : 'Sesi ini sudah checkout otomatis.', { checkin: completed });
      }
      const { data: completed, error: updateError } = await admin.from('checkins').update({ checkout_at: now.toISOString(), checkout_method: 'manual' }).eq('id', id).eq('user_id', profile.id).select('*').single();
      if (updateError) throw new ApiError(500, updateError.message);
      return json({ message: 'Checkout berhasil. Status kamu sekarang sudah checkout.', checkin: serializeCheckin(completed) });
    }

    if (route === '/api/member/occupancy' && method === 'GET') {
      await authenticated(req, 'member');
      return json({ occupancy: await occupancySnapshot() });
    }

    if (route === '/api/member/notifications' && method === 'GET') {
      const { profile } = await authenticated(req, 'member');
      await ensureMemberSystemNotifications(profile.id);
      const now = new Date().toISOString();
      const { data: allNotes, error } = await admin.from('notifications').select('*').eq('is_active', true).lte('scheduled_at', now).order('scheduled_at', { ascending: false }).order('id', { ascending: false }).limit(120);
      if (error) throw new ApiError(500, error.message);
      const notes = (allNotes || []).filter((n: any) => n.audience === 'all' || (n.audience === 'specific' && n.user_id === profile.id)).slice(0, 60);
      const ids = notes.map((n: any) => n.id);
      let reads: any[] = [];
      if (ids.length) {
        const result = await admin.from('notification_reads').select('*').eq('user_id', profile.id).in('notification_id', ids);
        if (result.error) throw new ApiError(500, result.error.message);
        reads = result.data || [];
      }
      const readMap = new Map(reads.map((r: any) => [String(r.notification_id), r.read_at]));
      const notifications = notes.map((n: any) => serializeNotification({ ...n, read_at: readMap.get(String(n.id)) || null }));
      return json({ notifications, unreadCount: notifications.filter((n: any) => !n.isRead).length });
    }

    const notificationReadMatch = route.match(/^\/api\/member\/notifications\/(\d+)\/read$/);
    if (notificationReadMatch && method === 'POST') {
      const { profile } = await authenticated(req, 'member');
      const id = Number(notificationReadMatch[1]);
      const { data: note } = await admin.from('notifications').select('*').eq('id', id).eq('is_active', true).maybeSingle();
      if (!note || !(note.audience === 'all' || (note.audience === 'specific' && note.user_id === profile.id))) throw new ApiError(404, 'Notifikasi tidak ditemukan.');
      const { error } = await admin.from('notification_reads').upsert({ notification_id: id, user_id: profile.id, read_at: new Date().toISOString() }, { onConflict: 'notification_id,user_id' });
      if (error) throw new ApiError(500, error.message);
      return json({ message: 'Notifikasi ditandai sudah dibaca.' });
    }

    if (route === '/api/member/notifications/read-all' && method === 'POST') {
      const { profile } = await authenticated(req, 'member');
      const now = new Date().toISOString();
      const { data: notes, error } = await admin.from('notifications').select('id,audience,user_id').eq('is_active', true).lte('scheduled_at', now);
      if (error) throw new ApiError(500, error.message);
      const relevant = (notes || []).filter((n: any) => n.audience === 'all' || (n.audience === 'specific' && n.user_id === profile.id));
      if (relevant.length) {
        const rows = relevant.map((n: any) => ({ notification_id: n.id, user_id: profile.id, read_at: now }));
        const result = await admin.from('notification_reads').upsert(rows, { onConflict: 'notification_id,user_id' });
        if (result.error) throw new ApiError(500, result.error.message);
      }
      return json({ message: 'Semua notifikasi sudah dibaca.' });
    }

    if (route === '/api/member/payment-options' && method === 'GET') {
      await authenticated(req, 'member');
      const bankAccountsRaw = await getSetting('bank_accounts', '[]');
      let bankAccounts: any[] = [];
      try { bankAccounts = JSON.parse(bankAccountsRaw); } catch { bankAccounts = []; }
      return json({
        qris: { name: await getSetting('qris_name', 'IRON HUB FITNESS'), imageUrl: await getSetting('qris_image_url', '/qris-placeholder.svg') },
        bankAccounts
      });
    }

    if (route === '/api/member/renewals' && method === 'POST') {
      const { profile } = await authenticated(req, 'member');
      const form = await req.formData();
      const planId = Number(form.get('planId'));
      const paymentMethod = String(form.get('paymentMethod') || '');
      const bankName = cleanText(form.get('bankName'), 60) || null;
      const proof = form.get('proof');
      if (!['qris', 'bank_transfer'].includes(paymentMethod)) throw new ApiError(400, 'Metode pembayaran tidak valid.');
      if (!(proof instanceof File)) throw new ApiError(400, 'Bukti pembayaran wajib diunggah.');
      if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(proof.type)) throw new ApiError(400, 'Bukti pembayaran harus JPG, PNG, WEBP, atau PDF.');
      if (proof.size > 5 * 1024 * 1024) throw new ApiError(400, 'Bukti pembayaran maksimal 5 MB.');
      const { data: plan, error: planError } = await admin.from('plans').select('*').eq('id', planId).eq('is_active', true).maybeSingle();
      if (planError) throw new ApiError(500, planError.message);
      if (!plan) throw new ApiError(404, 'Paket membership tidak ditemukan.');
      const { data: pending } = await admin.from('renewal_requests').select('id').eq('user_id', profile.id).eq('status', 'pending').maybeSingle();
      if (pending) throw new ApiError(409, 'Masih ada permintaan perpanjangan yang menunggu verifikasi admin.');
      const proofPath = `${profile.id}/${Date.now()}-${crypto.randomUUID()}.${extensionFromFile(proof)}`;
      const upload = await admin.storage.from('payment-proofs').upload(proofPath, proof, { contentType: proof.type, upsert: false });
      if (upload.error) throw new ApiError(500, upload.error.message);
      const { data: created, error } = await admin.from('renewal_requests').insert({
        user_id: profile.id,
        plan_id: plan.id,
        payment_method: paymentMethod,
        bank_name: bankName,
        amount: plan.price,
        proof_path: proofPath,
        status: 'pending',
        created_at: new Date().toISOString()
      }).select('id').single();
      if (error) {
        await admin.storage.from('payment-proofs').remove([proofPath]);
        throw new ApiError(500, error.message);
      }
      return json({ message: 'Bukti pembayaran dikirim. Admin akan melakukan verifikasi.', requestId: created.id }, 201);
    }

    if (route === '/api/member/renewals' && method === 'GET') {
      const { profile } = await authenticated(req, 'member');
      const { data, error } = await admin.from('renewal_requests').select('*, plans(name)').eq('user_id', profile.id).order('created_at', { ascending: false });
      if (error) throw new ApiError(500, error.message);
      const renewals = await Promise.all((data || []).map(async (r: any) => ({
        id: r.id,
        planName: r.plans?.name || '-',
        amount: Number(r.amount || 0),
        paymentMethod: r.payment_method,
        bankName: r.bank_name,
        proofUrl: await signedProof(r.proof_path),
        status: r.status,
        adminNote: r.admin_note,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at
      })));
      return json({ renewals });
    }

    if (route === '/api/admin/dashboard' && method === 'GET') {
      await authenticated(req, 'admin');
      const now = new Date();
      const nowIso = now.toISOString();
      const weekIso = new Date(now.getTime() + 7 * 86400000).toISOString();
      const activeMembers = await countQuery('memberships', (q) => q.neq('status', 'suspended').gte('end_date', nowIso));
      const { data: allMemberships, error: membershipError } = await admin.from('memberships').select('status,end_date');
      if (membershipError) throw new ApiError(500, membershipError.message);
      const expiredMembers = (allMemberships || []).filter((m: any) => m.status === 'suspended' || new Date(m.end_date).getTime() < now.getTime()).length;
      const expiringSoon = await countQuery('memberships', (q) => q.neq('status', 'suspended').gte('end_date', nowIso).lte('end_date', weekIso));
      const occupancy = await occupancySnapshot();
      const range = localRange('day');
      const visitsToday = await countQuery('checkins', (q) => q.gte('checkin_at', range.start).lt('checkin_at', range.end));
      const pendingRenewals = await countQuery('renewal_requests', (q) => q.eq('status', 'pending'));
      const { data: recent, error: recentError } = await admin.from('checkins').select('*, profiles(full_name,member_code)').gt('checkout_at', nowIso).order('checkin_at', { ascending: false }).limit(10);
      if (recentError) throw new ApiError(500, recentError.message);
      return json({
        stats: { activeMembers, expiredMembers, expiringSoon, insideNow: occupancy.current, visitsToday, pendingRenewals },
        occupancy,
        recentInside: (recent || []).map(serializeCheckin)
      });
    }

    if (route === '/api/admin/members' && method === 'GET') {
      await authenticated(req, 'admin');
      const search = cleanText(url.searchParams.get('search'), 100).toLowerCase();
      const inactiveFilter = url.searchParams.get('inactive') || 'all';
      const { data: profiles, error } = await admin.from('profiles').select('*').eq('role', 'member').order('created_at', { ascending: false }).limit(500);
      if (error) throw new ApiError(500, error.message);
      let filteredProfiles = (profiles || []).filter((p: any) => !search || [p.full_name, p.email, p.member_code].some((v) => String(v || '').toLowerCase().includes(search)));
      const ids = filteredProfiles.map((p: any) => p.id);
      let memberships: any[] = [];
      let checkins: any[] = [];
      if (ids.length) {
        const m = await admin.from('memberships').select('*, plans(name)').in('user_id', ids);
        if (m.error) throw new ApiError(500, m.error.message);
        memberships = m.data || [];
        const c = await admin.from('checkins').select('user_id,checkin_at').in('user_id', ids).order('checkin_at', { ascending: false });
        if (c.error) throw new ApiError(500, c.error.message);
        checkins = c.data || [];
      }
      const membershipMap = new Map(memberships.map((m: any) => [m.user_id, m]));
      const lastMap = new Map<string, string>();
      for (const c of checkins) if (!lastMap.has(c.user_id)) lastMap.set(c.user_id, c.checkin_at);
      let members = filteredProfiles.map((p: any) => {
        const m: any = membershipMap.get(p.id);
        let membership = null;
        if (m) {
          const status = membershipStatus(m);
          const nonActiveDays = status === 'expired' ? inactiveDays(m.end_date) : 0;
          membership = {
            planName: m.plans?.name || null,
            startDate: m.start_date,
            endDate: m.end_date,
            status,
            daysRemaining: daysRemaining(m.end_date),
            inactiveDays: nonActiveDays,
            deletionRecommended: nonActiveDays >= 60
          };
        }
        return { ...publicUser(p), membership, lastCheckin: lastMap.get(p.id) || null };
      });
      if (inactiveFilter === 'over60') members = members.filter((m: any) => m.membership?.status === 'expired' && m.membership?.inactiveDays >= 60);
      else if (inactiveFilter === 'expired') members = members.filter((m: any) => m.membership?.status === 'expired');
      return json({ members });
    }

    if (route === '/api/admin/members' && method === 'POST') {
      await authenticated(req, 'admin');
      const body: any = await bodyJson(req);
      const fullName = cleanText(body.fullName, 120);
      const email = cleanText(body.email, 180).toLowerCase();
      const phone = cleanText(body.phone, 30);
      const password = String(body.password || '');
      const planId = Number(body.planId);
      if (!fullName || !email || password.length < 8) throw new ApiError(400, 'Nama, email, dan password minimal 8 karakter wajib diisi.');
      const { data: plan } = await admin.from('plans').select('id').eq('id', planId).eq('is_active', true).maybeSingle();
      if (!plan) throw new ApiError(404, 'Paket membership tidak ditemukan.');
      const { data: exists } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
      if (exists) throw new ApiError(409, 'Email sudah digunakan.');
      const created = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, role: 'member', phone }
      });
      if (created.error || !created.data.user) throw new ApiError(400, created.error?.message || 'Gagal membuat member.');
      const userId = created.data.user.id;
      try {
        await admin.from('profiles').upsert({ id: userId, role: 'member', full_name: fullName, email, phone, updated_at: new Date().toISOString() }, { onConflict: 'id' });
        await extendMembership(userId, planId, 'reset');
      } catch (error) {
        await admin.auth.admin.deleteUser(userId);
        throw error;
      }
      const { data: member } = await admin.from('profiles').select('*').eq('id', userId).single();
      return json({ message: 'Member berhasil ditambahkan.', member: publicUser(member), membership: await membershipForUser(userId) }, 201);
    }

    const extendMatch = route.match(/^\/api\/admin\/members\/([0-9a-f-]+)\/extend$/i);
    if (extendMatch && method === 'POST') {
      await authenticated(req, 'admin');
      const userId = extendMatch[1];
      const body: any = await bodyJson(req);
      const planId = Number(body.planId);
      const { data: member } = await admin.from('profiles').select('id').eq('id', userId).eq('role', 'member').maybeSingle();
      if (!member) throw new ApiError(404, 'Member tidak ditemukan.');
      return json({ message: 'Membership berhasil diperpanjang.', membership: await extendMembership(userId, planId, 'append') });
    }

    const deleteMemberMatch = route.match(/^\/api\/admin\/members\/([0-9a-f-]+)$/i);
    if (deleteMemberMatch && method === 'DELETE') {
      await authenticated(req, 'admin');
      const userId = deleteMemberMatch[1];
      const { data: member, error } = await admin.from('profiles').select('*').eq('id', userId).eq('role', 'member').maybeSingle();
      if (error) throw new ApiError(500, error.message);
      if (!member) throw new ApiError(404, 'Member tidak ditemukan.');
      const { data: proofs } = await admin.from('renewal_requests').select('proof_path').eq('user_id', userId).not('proof_path', 'is', null);
      const proofPaths = (proofs || []).map((p: any) => p.proof_path).filter(Boolean);
      if (proofPaths.length) await admin.storage.from('payment-proofs').remove(proofPaths);
      if (member.avatar_path) await admin.storage.from('avatars').remove([member.avatar_path]);
      const removed = await admin.auth.admin.deleteUser(userId);
      if (removed.error) throw new ApiError(500, removed.error.message);
      return json({ message: `Member ${member.full_name} berhasil dihapus permanen.` });
    }

    if (route === '/api/admin/plans' && method === 'GET') {
      await authenticated(req, 'admin');
      const { data, error } = await admin.from('plans').select('*').order('is_active', { ascending: false }).order('category').order('duration_value').order('price');
      if (error) throw new ApiError(500, error.message);
      return json({ plans: (data || []).map(serializePlan) });
    }

    if (route === '/api/admin/plans' && method === 'POST') {
      await authenticated(req, 'admin');
      const body: any = await bodyJson(req);
      const name = cleanText(body.name, 100);
      const category = cleanText(body.category, 80) || 'Reguler';
      const durationValue = Number(body.durationValue);
      const durationUnit = cleanText(body.durationUnit, 20);
      const price = Number(body.price);
      const description = cleanText(body.description, 300);
      const benefits = Array.isArray(body.benefits) ? body.benefits.map((b: any) => cleanText(b, 120)).filter(Boolean).slice(0, 12) : [];
      if (name.length < 2) throw new ApiError(400, 'Nama paket minimal 2 karakter.');
      if (!Number.isInteger(durationValue) || durationValue <= 0 || durationValue > 3650) throw new ApiError(400, 'Jangka waktu paket tidak valid.');
      if (!['days', 'weeks', 'months'].includes(durationUnit)) throw new ApiError(400, 'Satuan durasi tidak valid.');
      if (!Number.isInteger(price) || price < 0) throw new ApiError(400, 'Harga paket tidak valid.');
      const durationMonths = durationUnit === 'months' ? durationValue : Math.max(1, Math.ceil((durationValue * (durationUnit === 'weeks' ? 7 : 1)) / 30));
      const now = new Date().toISOString();
      const { data, error } = await admin.from('plans').insert({ name, category, duration_months: durationMonths, duration_value: durationValue, duration_unit: durationUnit, price, description, benefits, is_active: true, created_at: now, updated_at: now }).select('*').single();
      if (error) throw new ApiError(500, error.message);
      return json({ message: 'Paket membership berhasil dibuat.', plan: serializePlan(data) }, 201);
    }

    const planMatch = route.match(/^\/api\/admin\/plans\/(\d+)$/);
    if (planMatch && method === 'PATCH') {
      await authenticated(req, 'admin');
      const id = Number(planMatch[1]);
      const body: any = await bodyJson(req);
      const name = cleanText(body.name, 100);
      const category = cleanText(body.category, 80) || 'Reguler';
      const durationValue = Number(body.durationValue);
      const durationUnit = cleanText(body.durationUnit, 20);
      const price = Number(body.price);
      const description = cleanText(body.description, 300);
      const benefits = Array.isArray(body.benefits) ? body.benefits.map((b: any) => cleanText(b, 120)).filter(Boolean).slice(0, 12) : [];
      const isActive = body.isActive === false ? false : true;
      if (name.length < 2 || !Number.isInteger(durationValue) || durationValue <= 0 || durationValue > 3650 || !['days', 'weeks', 'months'].includes(durationUnit) || !Number.isInteger(price) || price < 0) throw new ApiError(400, 'Data paket belum valid. Periksa nama, durasi, dan harga.');
      const durationMonths = durationUnit === 'months' ? durationValue : Math.max(1, Math.ceil((durationValue * (durationUnit === 'weeks' ? 7 : 1)) / 30));
      const { data, error } = await admin.from('plans').update({ name, category, duration_months: durationMonths, duration_value: durationValue, duration_unit: durationUnit, price, description, benefits, is_active: isActive, updated_at: new Date().toISOString() }).eq('id', id).select('*').maybeSingle();
      if (error) throw new ApiError(500, error.message);
      if (!data) throw new ApiError(404, 'Paket membership tidak ditemukan.');
      return json({ message: 'Paket membership berhasil diperbarui.', plan: serializePlan(data) });
    }

    if (planMatch && method === 'DELETE') {
      await authenticated(req, 'admin');
      const id = Number(planMatch[1]);
      const { data, error } = await admin.from('plans').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', id).select('id').maybeSingle();
      if (error) throw new ApiError(500, error.message);
      if (!data) throw new ApiError(404, 'Paket membership tidak ditemukan.');
      return json({ message: 'Paket dinonaktifkan. Data membership lama tetap tersimpan.' });
    }

    if (route === '/api/admin/settings' && method === 'GET') {
      await authenticated(req, 'admin');
      return json({ gymCapacity: Math.max(1, Number(await getSetting('gym_capacity', '40')) || 40) });
    }

    if (route === '/api/admin/settings' && method === 'PATCH') {
      await authenticated(req, 'admin');
      const body: any = await bodyJson(req);
      const gymCapacity = Number(body.gymCapacity);
      if (!Number.isInteger(gymCapacity) || gymCapacity < 1 || gymCapacity > 5000) throw new ApiError(400, 'Kapasitas gym harus antara 1 sampai 5.000 orang.');
      const { error } = await admin.from('gym_settings').upsert({ key: 'gym_capacity', value: String(gymCapacity) }, { onConflict: 'key' });
      if (error) throw new ApiError(500, error.message);
      return json({ message: 'Kapasitas gym berhasil diperbarui.', gymCapacity });
    }

    if (route === '/api/admin/notifications' && method === 'GET') {
      await authenticated(req, 'admin');
      const { data, error } = await admin.from('notifications').select('*, profiles!notifications_user_id_fkey(full_name)').order('scheduled_at', { ascending: false }).order('id', { ascending: false }).limit(100);
      if (error) throw new ApiError(500, error.message);
      return json({ notifications: (data || []).map((n: any) => serializeNotification({ ...n, member_name: n.profiles?.full_name })) });
    }

    if (route === '/api/admin/notifications' && method === 'POST') {
      const { profile } = await authenticated(req, 'admin');
      const body: any = await bodyJson(req);
      const type = cleanText(body.type, 20);
      const audience = cleanText(body.audience, 20);
      const userId = audience === 'specific' ? cleanText(body.userId, 80) : null;
      const title = cleanText(body.title, 120);
      const message = cleanText(body.message, 500);
      const scheduledAt = new Date(body.scheduledAt || Date.now());
      if (!['class', 'billing', 'promo', 'system'].includes(type)) throw new ApiError(400, 'Jenis notifikasi tidak valid.');
      if (!['all', 'specific'].includes(audience)) throw new ApiError(400, 'Target notifikasi tidak valid.');
      if (audience === 'specific') {
        const { data: target } = await admin.from('profiles').select('id').eq('id', userId).eq('role', 'member').maybeSingle();
        if (!target) throw new ApiError(404, 'Member tujuan tidak ditemukan.');
      }
      if (title.length < 3 || message.length < 5 || Number.isNaN(scheduledAt.getTime())) throw new ApiError(400, 'Judul, pesan, atau jadwal notifikasi belum valid.');
      const { data, error } = await admin.from('notifications').insert({ audience, user_id: userId, type, title, message, scheduled_at: scheduledAt.toISOString(), created_at: new Date().toISOString(), created_by: profile.id, is_active: true }).select('id').single();
      if (error) throw new ApiError(500, error.message);
      return json({ message: scheduledAt.getTime() > Date.now() ? 'Notifikasi berhasil dijadwalkan.' : 'Notifikasi berhasil dikirim.', notificationId: data.id }, 201);
    }

    const deleteNotificationMatch = route.match(/^\/api\/admin\/notifications\/(\d+)$/);
    if (deleteNotificationMatch && method === 'DELETE') {
      await authenticated(req, 'admin');
      const id = Number(deleteNotificationMatch[1]);
      const { data, error } = await admin.from('notifications').update({ is_active: false }).eq('id', id).select('id').maybeSingle();
      if (error) throw new ApiError(500, error.message);
      if (!data) throw new ApiError(404, 'Notifikasi tidak ditemukan.');
      return json({ message: 'Notifikasi dinonaktifkan.' });
    }

    if (route === '/api/admin/renewals' && method === 'GET') {
      await authenticated(req, 'admin');
      const status = url.searchParams.get('status');
      let query: any = admin.from('renewal_requests').select('*, profiles!renewal_requests_user_id_fkey(full_name,member_code), plans(name,duration_months)').order('created_at', { ascending: false });
      if (['pending', 'approved', 'rejected'].includes(String(status))) query = query.eq('status', status);
      const { data, error } = await query;
      if (error) throw new ApiError(500, error.message);
      const renewals = await Promise.all((data || []).map(async (r: any) => ({
        id: r.id,
        userId: r.user_id,
        memberName: r.profiles?.full_name,
        memberCode: r.profiles?.member_code,
        planId: r.plan_id,
        planName: r.plans?.name,
        durationMonths: r.plans?.duration_months,
        paymentMethod: r.payment_method,
        bankName: r.bank_name,
        amount: Number(r.amount || 0),
        proofUrl: await signedProof(r.proof_path),
        status: r.status,
        adminNote: r.admin_note,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at
      })));
      return json({ renewals });
    }

    const renewalActionMatch = route.match(/^\/api\/admin\/renewals\/(\d+)\/(approve|reject)$/);
    if (renewalActionMatch && method === 'POST') {
      const { profile } = await authenticated(req, 'admin');
      const id = Number(renewalActionMatch[1]);
      const action = renewalActionMatch[2];
      const body: any = await bodyJson(req);
      const { data: request, error } = await admin.from('renewal_requests').select('*').eq('id', id).maybeSingle();
      if (error) throw new ApiError(500, error.message);
      if (!request) throw new ApiError(404, 'Permintaan tidak ditemukan.');
      if (request.status !== 'pending') throw new ApiError(409, 'Permintaan ini sudah diproses.');
      if (action === 'approve') {
        const membership = await extendMembership(request.user_id, Number(request.plan_id), 'append');
        const update = await admin.from('renewal_requests').update({ status: 'approved', admin_note: cleanText(body.adminNote, 300) || 'Pembayaran terverifikasi.', reviewed_at: new Date().toISOString(), reviewed_by: profile.id }).eq('id', id);
        if (update.error) throw new ApiError(500, update.error.message);
        return json({ message: 'Pembayaran disetujui dan membership diperpanjang.', membership });
      }
      const update = await admin.from('renewal_requests').update({ status: 'rejected', admin_note: cleanText(body.adminNote, 300) || 'Bukti pembayaran belum dapat diverifikasi.', reviewed_at: new Date().toISOString(), reviewed_by: profile.id }).eq('id', id);
      if (update.error) throw new ApiError(500, update.error.message);
      return json({ message: 'Permintaan perpanjangan ditolak.' });
    }

    if (route === '/api/admin/checkin-qr' && method === 'GET') {
      await authenticated(req, 'admin');
      const origin = PUBLIC_APP_URL || String(req.headers.get('origin') || '').replace(/\/$/, '');
      if (!origin) throw new ApiError(500, 'PUBLIC_APP_URL belum diatur dan origin aplikasi tidak tersedia.');
      return json({ checkinUrl: `${origin}/?checkin=${encodeURIComponent(CHECKIN_TOKEN)}`, autoCheckoutHours: 12 });
    }

    throw new ApiError(404, `Endpoint tidak ditemukan: ${method} ${route}`);
  } catch (error) {
    console.error(error);
    if (error instanceof ApiError) return json({ message: error.message, ...(error.data || {}) }, error.status);
    return json({ message: error instanceof Error ? error.message : 'Terjadi kesalahan pada server.' }, 500);
  }
});
