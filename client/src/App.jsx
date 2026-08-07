import React, { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Html5Qrcode } from 'html5-qrcode';
import { api, assetUrl, clearSession, formatDate, formatMoney, setSession } from './api.js';

const memberNav = [
  ['home', 'Home', '⌂'],
  ['membership', 'Membership', '◴'],
  ['checkins', 'Check-in', '⌁'],
  ['profile', 'Profil', '○']
];
const adminNav = [
  ['dashboard', 'Dashboard', '⌂'],
  ['members', 'Member', '◎'],
  ['plans', 'Paket', '◇'],
  ['renewals', 'Approval', '✓'],
  ['notifications', 'Notifikasi', '◉'],
  ['qr', 'QR Check-in', '▦']
];

function safeStoredUser() {
  try { return JSON.parse(localStorage.getItem('ironhub_user') || 'null'); } catch { return null; }
}

function useRemote(path, refreshKey = 0) {
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  useEffect(() => {
    let active = true;
    setState((old) => ({ ...old, loading: !old.data, error: '' }));
    api(path).then((data) => active && setState({ loading: false, data, error: '' }))
      .catch((error) => active && setState({ loading: false, data: null, error: error.message }));
    return () => { active = false; };
  }, [path, refreshKey]);
  return state;
}

export default function App() {
  const [user, setUser] = useState(safeStoredUser);
  const [view, setView] = useState(user?.role === 'admin' ? 'dashboard' : 'home');
  const [toast, setToast] = useState(null);
  const checkinToken = new URLSearchParams(window.location.search).get('checkin');

  useEffect(() => {
    if (!user) return;
    api('/api/me').then(({ user: fresh }) => {
      setUser(fresh);
      localStorage.setItem('ironhub_user', JSON.stringify(fresh));
    }).catch((error) => {
      if (error.status === 401) logout();
    });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(id);
  }, [toast]);

  function notify(message, type = 'success') { setToast({ message, type }); }
  function updateUser(nextUser) {
    setUser(nextUser);
    localStorage.setItem('ironhub_user', JSON.stringify(nextUser));
  }
  function logout() {
    clearSession();
    setUser(null);
    setView('home');
  }

  if (!user) return <><Login onLogin={(next) => { setUser(next); setView(next.role === 'admin' ? 'dashboard' : 'home'); }} notify={notify} />{toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}</>;

  if (user.role === 'member' && checkinToken) {
    return <MemberCheckinPage user={user} token={checkinToken} logout={logout} notify={notify} />;
  }

  return (
    <div className={`app-shell ${user.role}`}>
      <Sidebar user={user} items={user.role === 'admin' ? adminNav : memberNav} view={view} setView={setView} logout={logout} />
      <main className="main-content">
        {user.role === 'member'
          ? <MemberRouter view={view} user={user} setView={setView} notify={notify} logout={logout} onUserUpdate={updateUser} />
          : <AdminRouter view={view} user={user} notify={notify} />}
      </main>
      <MobileNav items={user.role === 'admin' ? adminNav : memberNav} view={view} setView={setView} />
      {user.role === 'admin' && <button type="button" className="mobile-admin-logout" onClick={logout} aria-label="Keluar dari akun admin">↪</button>}
      {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
    </div>
  );
}

function Login({ onLogin, notify }) {
  const [form, setForm] = useState({ email: 'member@ironhub.test', password: 'Member123!' });
  const [loading, setLoading] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    try {
      const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify(form) });
      setSession(result.token, result.user, result.refreshToken);
      onLogin(result.user);
    } catch (error) { notify(error.message, 'error'); }
    finally { setLoading(false); }
  }
  return (
    <div className="login-page">
      <div className="login-visual">
        <div className="brand-mark large"><span>IH</span></div>
        <p className="eyebrow">KINETIC PERFORMANCE SYSTEM</p>
        <h1>TRAIN.<br /><span>TRACK.</span><br />TRANSFORM.</h1>
        <p>Kelola membership, check-in, dan aktivitas gym dalam satu aplikasi mobile-first.</p>
      </div>
      <form className="login-card" onSubmit={submit}>
        <div className="brand-mobile"><div className="brand-mark"><span>IH</span></div><b>IRON HUB</b></div>
        <p className="eyebrow">WELCOME BACK</p>
        <h2>Masuk ke akun</h2>
        <Field label="Email" type="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} required />
        <Field label="Password" type="password" value={form.password} onChange={(v) => setForm({ ...form, password: v })} required />
        <button className="btn primary wide" disabled={loading}>{loading ? 'Memproses...' : 'Masuk'}</button>
        <div className="demo-box">
          <b>Akun demo</b>
          <button type="button" onClick={() => setForm({ email: 'member@ironhub.test', password: 'Member123!' })}>Member aktif: member@ironhub.test / Member123!</button>
          <button type="button" onClick={() => setForm({ email: 'expired@ironhub.test', password: 'Member123!' })}>Member expired: expired@ironhub.test / Member123!</button>
          <button type="button" onClick={() => setForm({ email: 'admin@ironhub.test', password: 'Admin123!' })}>Admin: admin@ironhub.test / Admin123!</button>
        </div>
      </form>
    </div>
  );
}

function Sidebar({ user, items, view, setView, logout }) {
  return (
    <aside className="sidebar">
      <div className="side-brand"><div className="brand-mark"><span>IH</span></div><div><b>IRON HUB</b><small>HIGH PERFORMANCE</small></div></div>
      <button className="user-mini" onClick={() => user.role === 'member' && setView('profile')} aria-label={user.role === 'member' ? 'Buka profil' : 'Akun admin'}>
        <Avatar user={user} />
        <span><b>{user.fullName}</b><small>{user.role === 'admin' ? 'Administrator' : user.memberCode}</small></span>
      </button>
      <nav>{items.map(([key, label, glyph]) => <button key={key} className={view === key ? 'active' : ''} onClick={() => setView(key)}><span>{glyph}</span>{label}</button>)}</nav>
      {user.role === 'admin' && <button className="logout" onClick={logout}>↪ Keluar</button>}
    </aside>
  );
}

function MobileNav({ items, view, setView }) {
  return <nav className="mobile-nav">{items.map(([key, label, glyph]) => <button key={key} className={view === key ? 'active' : ''} onClick={() => setView(key)}><span>{glyph}</span><small>{label}</small></button>)}</nav>;
}

function MemberRouter({ view, user, setView, notify, logout, onUserUpdate }) {
  if (view === 'membership') return <MembershipPage notify={notify} />;
  if (view === 'checkins') return <CheckinHistory />;
  if (view === 'profile') return <ProfilePage user={user} notify={notify} logout={logout} onUserUpdate={onUserUpdate} />;
  if (view === 'scanner') return <QRScanner notify={notify} setView={setView} />;
  if (view === 'gym-status') return <GymStatusPage notify={notify} setView={setView} />;
  return <MemberDashboard setView={setView} notify={notify} />;
}

function MemberDashboard({ setView, notify }) {
  const [refresh, setRefresh] = useState(0);
  const [expiredWarning, setExpiredWarning] = useState(false);
  useEffect(() => { const id = setInterval(() => setRefresh((value) => value + 1), 20000); return () => clearInterval(id); }, []);
  const remote = useRemote('/api/member/dashboard', refresh);
  if (remote.loading) return <Loading />;
  if (remote.error) return <ErrorState message={remote.error} />;
  const { user, membership, occupancy, stats, activeSession, recentCheckins } = remote.data;
  const durationValue = Number(membership?.durationValue || 1);
  const totalDays = membership?.durationUnit === 'days' ? durationValue : membership?.durationUnit === 'weeks' ? durationValue * 7 : durationValue * 30;
  const progress = membership?.status === 'active' ? Math.max(0, Math.min(100, (membership.daysRemaining / Math.max(1, totalDays)) * 100)) : 0;
  const canCheckin = membership?.status === 'active';

  function openCheckin() {
    if (activeSession) return setView('gym-status');
    if (!canCheckin) return setExpiredWarning(true);
    setView('scanner');
  }

  return (
    <div className="page member-page">
      <Header title={`Halo, ${firstName(user.fullName)}!`} subtitle="Tetap konsisten. Setiap sesi membangun progres." action={<MemberNotificationBell notify={notify} />} />
      <section className={`member-hero ${canCheckin ? '' : 'expired-membership'}`}>
        <div><p className="eyebrow">MEMBERSHIP STATUS</p><h2>{canCheckin ? `${membership.daysRemaining} Hari` : 'Tidak Aktif'}<span>{canCheckin ? 'Lagi' : 'Perlu Diperpanjang'}</span></h2><p>{canCheckin ? `Aktif sampai ${formatDate(membership.endDate)}` : `Berakhir pada ${formatDate(membership?.endDate)}. Check-in sementara dinonaktifkan.`}</p></div>
        <button className="btn primary" onClick={() => setView('membership')}>{canCheckin ? 'Perpanjang' : 'Aktifkan Lagi'}</button>
        <div className="progress-ring" style={{ '--progress': `${progress * 3.6}deg` }}><div><b>{membership?.daysRemaining || 0}</b><small>HARI</small></div></div>
      </section>

      <section className={`occupancy-card ${occupancy.level}`}>
        <div className="occupancy-copy"><span className="icon-box">▥</span><div><p className="eyebrow">KAPASITAS GYM REAL-TIME</p><h3>{occupancy.current} orang sedang latihan</h3><p>{occupancy.label} • {occupancy.available} slot masih tersedia dari kapasitas {occupancy.capacity} orang.</p></div></div>
        <div className="occupancy-meter"><div><span style={{ width: `${occupancy.percent}%` }} /></div><b>{occupancy.percent}%</b></div>
      </section>

      <div className="quick-grid">
        <button className={`quick-card ${activeSession ? 'inside' : ''} ${!canCheckin && !activeSession ? 'disabled-checkin' : ''}`} onClick={openCheckin}><span className="icon-box">⌁</span><div><small>{activeSession ? 'STATUS CHECK-IN' : 'CHECK-IN'}</small><b>{activeSession ? 'Sedang di Gym' : canCheckin ? 'Scan QR Gym' : 'Membership Habis'}</b></div></button>
        <div className="quick-card"><span className="icon-box">↗</span><div><small>BULAN INI</small><b>{stats.thisMonth} Kunjungan</b></div></div>
        <div className="quick-card"><span className="icon-box">◎</span><div><small>TOTAL SESI</small><b>{stats.totalVisits} Sesi</b></div></div>
      </div>
      <SectionTitle title="Kunjungan Terakhir" action="Lihat Semua" onAction={() => setView('checkins')} />
      <div className="list-card">
        {recentCheckins.length ? recentCheckins.map((item) => <VisitRow key={item.id} item={item} />) : <Empty text="Belum ada riwayat check-in." />}
      </div>
      {expiredWarning && <ExpiredMembershipModal membership={membership} onClose={() => setExpiredWarning(false)} onRenew={() => { setExpiredWarning(false); setView('membership'); }} />}
    </div>
  );
}

function ExpiredMembershipModal({ membership, onClose, onRenew }) {
  return (
    <Modal title="Check-in Tidak Tersedia" onClose={onClose}>
      <div className="expired-warning-content">
        <div className="decision-banner reject"><span>!</span><div><b>Membership kamu sudah habis</b><p>Berakhir pada {formatDate(membership?.endDate)} • nonaktif {membership?.inactiveDays || 0} hari</p></div></div>
        <p>Kamu belum bisa melakukan check-in. Pilih paket dan kirim bukti pembayaran terlebih dahulu untuk mengaktifkan membership kembali.</p>
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Nanti</button><button type="button" className="btn primary" onClick={onRenew}>Perpanjang Sekarang</button></div>
      </div>
    </Modal>
  );
}


function MemberNotificationBell({ notify }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ notifications: [], unreadCount: 0 });
  const [loading, setLoading] = useState(true);
  const [permission, setPermission] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

  async function showBrowserNotification(item) {
    try {
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.ready;
        await registration.showNotification(item.title, { body: item.message, tag: `ironhub-${item.id}`, icon: '/qris-placeholder.svg', data: { url: window.location.origin } });
      } else if (typeof Notification !== 'undefined') {
        new Notification(item.title, { body: item.message, tag: `ironhub-${item.id}` });
      }
    } catch {
      // Notifikasi di dalam aplikasi tetap tersedia walau browser menolak push.
    }
  }

  async function loadNotifications(silent = false) {
    if (!silent) setLoading(true);
    try {
      const result = await api('/api/member/notifications');
      setData(result);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const notified = new Set(JSON.parse(localStorage.getItem('ironhub_notified_ids') || '[]'));
        const fresh = result.notifications.filter((item) => !item.isRead && !notified.has(item.id));
        for (const item of fresh.slice().reverse()) {
          await showBrowserNotification(item);
          notified.add(item.id);
        }
        localStorage.setItem('ironhub_notified_ids', JSON.stringify([...notified].slice(-100)));
      }
    } catch (error) {
      if (!silent) notify(error.message, 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    loadNotifications();
    const id = setInterval(() => loadNotifications(true), 30000);
    return () => clearInterval(id);
  }, []);

  async function enablePush() {
    if (typeof Notification === 'undefined') return notify('Browser ini belum mendukung notifikasi.', 'error');
    if (!window.isSecureContext) return notify('Push browser memerlukan HTTPS atau localhost. Notifikasi di dalam aplikasi tetap aktif.', 'error');
    const next = await Notification.requestPermission();
    setPermission(next);
    if (next === 'granted') {
      notify('Push notification berhasil diaktifkan.');
      loadNotifications(true);
    } else {
      notify('Izin notifikasi belum diberikan.', 'error');
    }
  }

  async function markRead(item) {
    if (!item.isRead) {
      try {
        await api(`/api/member/notifications/${item.id}/read`, { method: 'POST' });
        setData((old) => ({
          unreadCount: Math.max(0, old.unreadCount - 1),
          notifications: old.notifications.map((row) => row.id === item.id ? { ...row, isRead: true } : row)
        }));
      } catch (error) { notify(error.message, 'error'); }
    }
  }

  async function readAll() {
    try {
      await api('/api/member/notifications/read-all', { method: 'POST' });
      setData((old) => ({ unreadCount: 0, notifications: old.notifications.map((item) => ({ ...item, isRead: true })) }));
    } catch (error) { notify(error.message, 'error'); }
  }

  return (
    <>
      <button type="button" className="notification-bell" onClick={() => setOpen(true)} aria-label="Buka notifikasi">
        <span>◉</span>{data.unreadCount > 0 && <b>{Math.min(99, data.unreadCount)}</b>}
      </button>
      {open && (
        <Modal title="Notifikasi" onClose={() => setOpen(false)}>
          <div className="notification-center">
            <div className="notification-toolbar">
              <div><b>Notifikasi Pintar</b><p>Pengingat kelas, masa aktif membership, dan promo terbaru.</p></div>
              {permission !== 'granted' && <button type="button" className="btn compact primary" onClick={enablePush}>Aktifkan Push</button>}
            </div>
            {!window.isSecureContext && <div className="secure-warning"><b>Push browser belum aktif</b><span>Aplikasi sedang dibuka lewat HTTP. Gunakan HTTPS untuk menerima notifikasi browser. Notifikasi di halaman ini tetap berjalan.</span></div>}
            {data.unreadCount > 0 && <button type="button" className="text-button read-all" onClick={readAll}>Tandai semua sudah dibaca</button>}
            <div className="notification-list">
              {loading ? <div className="mini-loading">Memuat notifikasi...</div> : data.notifications.length ? data.notifications.map((item) => (
                <button type="button" key={item.id} className={`notification-item ${item.isRead ? 'read' : 'unread'} ${item.type}`} onClick={() => markRead(item)}>
                  <span className="notification-type-icon">{notificationIcon(item.type)}</span>
                  <div><small>{notificationTypeLabel(item.type)} • {formatDate(item.scheduledAt, true)}</small><b>{item.title}</b><p>{item.message}</p></div>
                  {!item.isRead && <i />}
                </button>
              )) : <Empty text="Belum ada notifikasi." />}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}


function GymStatusPage({ notify, setView }) {
  const remote = useRemote('/api/member/dashboard');
  const [session, setSession] = useState(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (remote.data?.activeSession) setSession(remote.data.activeSession);
  }, [remote.data]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  if (remote.loading) return <Loading />;
  if (remote.error) return <ErrorState message={remote.error} />;

  async function checkout() {
    if (!session?.id) return;
    setCheckingOut(true);
    try {
      const result = await api(`/api/member/checkins/${session.id}/checkout`, { method: 'POST' });
      setSession(result.checkin);
      setCheckoutOpen(false);
      notify(result.message);
    } catch (error) {
      if (error.data?.checkin) setSession(error.data.checkin);
      notify(error.message, 'error');
      setCheckoutOpen(false);
    } finally {
      setCheckingOut(false);
    }
  }

  if (!session) {
    return (
      <div className="page member-page">
        <Header title="Status di Gym" subtitle="Tidak ada sesi check-in yang sedang aktif." />
        <section className="gym-status-card empty-status">
          <div className="gym-status-symbol">○</div>
          <p className="eyebrow">TIDAK SEDANG DI GYM</p>
          <h2>Belum Check-in</h2>
          <p>Scan QR gym terlebih dahulu untuk memulai sesi latihan.</p>
          <button className="btn primary" onClick={() => setView('scanner')}>Scan QR Check-in</button>
        </section>
      </div>
    );
  }

  const isInside = session.isInside && new Date(session.checkoutAt).getTime() > now;
  return (
    <div className="page member-page">
      <Header title="Status di Gym" subtitle={isInside ? 'Selesaikan sesi dengan checkout saat latihan selesai.' : 'Sesi kunjungan sudah selesai.'} />
      <section className={`gym-status-card ${isInside ? 'inside' : 'checked-out'}`}>
        <div className="gym-status-symbol">{isInside ? '●' : '✓'}</div>
        <p className="eyebrow">{isInside ? 'STATUS AKTIF' : 'STATUS SELESAI'}</p>
        <h2>{isInside ? 'Sedang Berada di Gym' : 'Sudah Checkout'}</h2>
        <p>{isInside ? 'Kamu masih tercatat berada di area gym.' : 'Terima kasih sudah berlatih di Iron Hub.'}</p>

        <div className="gym-session-grid">
          <div><small>CHECK-IN</small><b>{formatDate(session.checkinAt, true)}</b></div>
          <div><small>{isInside ? 'CHECKOUT OTOMATIS' : 'CHECKOUT'}</small><b>{formatDate(isInside ? session.autoCheckoutAt : session.checkoutAt, true)}</b></div>
          <div><small>DURASI</small><b>{formatDuration(session.checkinAt, isInside ? new Date() : session.checkoutAt)}</b></div>
        </div>

        {isInside ? (
          <>
            <div className="auto-checkout-note"><span>◷</span><p>Kalau lupa checkout, sistem akan menyelesaikan sesi otomatis maksimal 12 jam setelah check-in.</p></div>
            <button className="btn primary wide checkout-button" onClick={() => setCheckoutOpen(true)}>Checkout Sekarang</button>
          </>
        ) : (
          <>
            <StatusBadge status={session.checkoutMethod === 'manual' ? 'checked_out' : 'auto_checked_out'} />
            <button className="btn ghost wide checkout-button" onClick={() => setView('home')}>Kembali ke Dashboard</button>
          </>
        )}
      </section>
      {checkoutOpen && <CheckoutConfirmModal session={session} loading={checkingOut} onClose={() => !checkingOut && setCheckoutOpen(false)} onConfirm={checkout} />}
    </div>
  );
}

function CheckoutConfirmModal({ session, loading, onClose, onConfirm }) {
  return (
    <Modal title="Konfirmasi Checkout" onClose={onClose}>
      <div className="checkout-confirm">
        <div className="decision-banner approve"><span>✓</span><div><b>Selesaikan sesi gym sekarang?</b><p>Check-in sejak {formatDate(session.checkinAt, true)}</p></div></div>
        <p>Setelah checkout, status “Sedang di Gym” akan berubah menjadi “Sudah Checkout”.</p>
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose} disabled={loading}>Batal</button><button type="button" className="btn primary" onClick={onConfirm} disabled={loading}>{loading ? 'Memproses...' : 'Ya, Checkout'}</button></div>
      </div>
    </Modal>
  );
}

function MembershipPage({ notify }) {
  const [refresh, setRefresh] = useState(0);
  const plansRemote = useRemote('/api/plans');
  const optionsRemote = useRemote('/api/member/payment-options');
  const renewalsRemote = useRemote('/api/member/renewals', refresh);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [method, setMethod] = useState('qris');
  const [bankName, setBankName] = useState('BCA');
  const [proof, setProof] = useState(null);
  const [sending, setSending] = useState(false);

  useEffect(() => { if (!selectedPlan && plansRemote.data?.plans?.length) setSelectedPlan(plansRemote.data.plans[0]); }, [plansRemote.data]);
  if (plansRemote.loading || optionsRemote.loading || renewalsRemote.loading) return <Loading />;
  if (plansRemote.error || optionsRemote.error || renewalsRemote.error) return <ErrorState message={plansRemote.error || optionsRemote.error || renewalsRemote.error} />;

  async function submit(event) {
    event.preventDefault();
    if (!proof) return notify('Unggah bukti pembayaran terlebih dahulu.', 'error');
    const body = new FormData();
    body.append('planId', selectedPlan.id);
    body.append('paymentMethod', method);
    body.append('bankName', method === 'bank_transfer' ? bankName : '');
    body.append('proof', proof);
    setSending(true);
    try {
      const result = await api('/api/member/renewals', { method: 'POST', body });
      notify(result.message);
      setProof(null);
      setRefresh((v) => v + 1);
    } catch (error) { notify(error.message, 'error'); }
    finally { setSending(false); }
  }

  return (
    <div className="page member-page">
      <Header title="Perpanjang Membership" subtitle="Pilih paket, transfer langsung ke gym, lalu unggah bukti pembayaran." />
      <div className="renew-layout">
        <form className="panel renew-form" onSubmit={submit}>
          <SectionTitle title="1. Pilih Paket" />
          <div className="plan-grid">{plansRemote.data.plans.map((plan) => <button type="button" key={plan.id} className={`plan-card ${selectedPlan?.id === plan.id ? 'selected' : ''}`} onClick={() => setSelectedPlan(plan)}><small>{plan.category.toUpperCase()} • {plan.durationLabel}</small><b>{plan.name}</b><strong>{formatMoney(plan.price)}</strong><span>{plan.description}</span></button>)}</div>
          <SectionTitle title="2. Metode Pembayaran" />
          <div className="method-tabs"><button type="button" className={method === 'qris' ? 'active' : ''} onClick={() => setMethod('qris')}>QRIS</button><button type="button" className={method === 'bank_transfer' ? 'active' : ''} onClick={() => setMethod('bank_transfer')}>Bank Transfer</button></div>
          {method === 'qris' ? <div className="payment-box"><img src={assetUrl(optionsRemote.data.qris.imageUrl)} alt="QRIS Gym" /><div><b>{optionsRemote.data.qris.name}</b><p>Scan QRIS menggunakan aplikasi bank/e-wallet, bayar sesuai nominal, lalu simpan bukti.</p></div></div>
            : <div className="bank-list">{optionsRemote.data.bankAccounts.map((account) => <label key={account.bank} className={bankName === account.bank ? 'selected' : ''}><input type="radio" name="bank" checked={bankName === account.bank} onChange={() => setBankName(account.bank)} /><span><b>{account.bank} — {account.account_number}</b><small>{account.account_name}</small></span></label>)}</div>}
          <SectionTitle title="3. Unggah Bukti" />
          <label className="file-drop"><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setProof(e.target.files?.[0] || null)} /><b>{proof ? proof.name : 'Pilih foto/PDF bukti pembayaran'}</b><small>Maksimal 5 MB. Admin akan memverifikasi secara manual.</small></label>
          <div className="total-row"><span>Total Pembayaran</span><b>{formatMoney(selectedPlan?.price)}</b></div>
          <button className="btn primary wide" disabled={sending || !selectedPlan}>{sending ? 'Mengirim...' : 'Kirim Bukti ke Admin'}</button>
        </form>
        <div className="panel">
          <SectionTitle title="Status Pengajuan" />
          <div className="request-list">{renewalsRemote.data.renewals.length ? renewalsRemote.data.renewals.map((item) => <div className="request-item" key={item.id}><div><b>{item.planName}</b><small>{formatDate(item.createdAt, true)}</small></div><StatusBadge status={item.status} /><p>{formatMoney(item.amount)} • {item.paymentMethod === 'qris' ? 'QRIS' : `Transfer ${item.bankName || ''}`}</p>{item.adminNote && <em>{item.adminNote}</em>}</div>) : <Empty text="Belum ada pengajuan perpanjangan." />}</div>
        </div>
      </div>
    </div>
  );
}

function CheckinHistory() {
  const remote = useRemote('/api/member/checkins');
  if (remote.loading) return <Loading />;
  if (remote.error) return <ErrorState message={remote.error} />;
  const groups = groupByMonth(remote.data.checkins);
  return <div className="page member-page"><Header title="Riwayat Check-in" subtitle="Checkout dapat dilakukan manual. Jika lupa, sesi selesai otomatis maksimal 12 jam setelah check-in." />{Object.entries(groups).map(([month, items]) => <section key={month}><SectionTitle title={month} action={`${items.length} sesi`} /><div className="list-card">{items.map((item) => <VisitRow key={item.id} item={item} />)}</div></section>)}{!remote.data.checkins.length && <Empty text="Belum ada aktivitas." />}</div>;
}

function ProfilePage({ user, notify, logout, onUserUpdate }) {
  const remote = useRemote('/api/member/dashboard');
  const [form, setForm] = useState({ fullName: user.fullName || '', email: user.email || '', phone: user.phone || '' });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    setForm({ fullName: user.fullName || '', email: user.email || '', phone: user.phone || '' });
  }, [user.fullName, user.email, user.phone]);

  if (remote.loading) return <Loading />;
  if (remote.error) return <ErrorState message={remote.error} />;
  const data = remote.data;

  async function saveProfile(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await api('/api/member/profile', { method: 'PATCH', body: JSON.stringify(form) });
      onUserUpdate(result.user);
      notify(result.message);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function uploadAvatar(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const body = new FormData();
    body.append('avatar', file);
    setUploading(true);
    try {
      const result = await api('/api/member/profile/avatar', { method: 'POST', body });
      onUserUpdate(result.user);
      notify(result.message);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="page member-page">
      <Header title="Profil Member" subtitle="Ubah foto dan informasi akunmu dari halaman ini." />
      <section className="profile-hero editable-profile">
        <div className="profile-avatar-wrap">
          <Avatar user={user} size="huge" />
          <button type="button" className="avatar-edit" onClick={() => fileRef.current?.click()} disabled={uploading} aria-label="Ganti foto profil">
            {uploading ? '…' : '✎'}
          </button>
          <input ref={fileRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadAvatar} />
        </div>
        <h2>{user.fullName}</h2>
        <p>{user.memberCode} • Member sejak {formatDate(user.createdAt)}</p>
        <button type="button" className="text-button profile-photo-action" onClick={() => fileRef.current?.click()} disabled={uploading}>{uploading ? 'Mengunggah foto...' : 'Ganti foto profil'}</button>
        <div className="profile-stats"><div><b>{data?.stats.totalVisits || 0}</b><small>KUNJUNGAN</small></div><div><b>{data?.membership?.daysRemaining || 0}</b><small>HARI TERSISA</small></div></div>
      </section>

      <form className="panel profile-form" onSubmit={saveProfile}>
        <SectionTitle title="Informasi Pribadi" />
        <div className="profile-form-grid">
          <Field label="Nama Lengkap" value={form.fullName} onChange={(value) => setForm({ ...form, fullName: value })} required />
          <Field label="Email" type="email" value={form.email} onChange={(value) => setForm({ ...form, email: value })} required />
          <Field label="Nomor HP" value={form.phone} onChange={(value) => setForm({ ...form, phone: value })} hint="Nomor yang dapat dihubungi oleh admin gym" />
          <label className="field"><span>Status Membership</span><input value={data?.membership?.status === 'active' ? 'Aktif' : 'Tidak Aktif'} disabled /></label>
        </div>
        <div className="profile-form-actions"><button className="btn primary" disabled={saving}>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</button></div>
      </form>

      <section className="panel profile-logout-card">
        <div><b>Keluar dari akun</b><p>Gunakan tombol ini untuk mengakhiri sesi login di perangkat ini.</p></div>
        <button type="button" className="btn danger" onClick={logout}>Keluar</button>
      </section>
    </div>
  );
}

function QRScanner({ notify, setView }) {
  const readerId = 'ironhub-member-qr-reader';
  const scannerRef = useRef(null);
  const processingRef = useRef(false);
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('Tekan tombol mulai lalu arahkan kamera ke QR check-in gym.');
  const membershipRemote = useRemote('/api/member/dashboard');

  useEffect(() => () => {
    const scanner = scannerRef.current;
    if (!scanner) return;
    Promise.resolve(scanner.isScanning ? scanner.stop() : undefined)
      .catch(() => {})
      .finally(() => { try { scanner.clear(); } catch { /* sudah dibersihkan */ } });
  }, []);

  function tokenFromResult(decodedText) {
    const value = String(decodedText || '').trim();
    try {
      const parsed = new URL(value, window.location.origin);
      return parsed.searchParams.get('checkin') || (value.startsWith('IRON-HUB-') ? value : '');
    } catch {
      return value.startsWith('IRON-HUB-') ? value : '';
    }
  }

  async function stopScanner() {
    const scanner = scannerRef.current;
    if (!scanner) return;
    try {
      if (scanner.isScanning) await scanner.stop();
      await scanner.clear();
    } catch {
      // Scanner mungkin sudah berhenti.
    }
    scannerRef.current = null;
  }

  async function processResult(decodedText) {
    if (processingRef.current) return;
    processingRef.current = true;
    const token = tokenFromResult(decodedText);
    if (!token) {
      await stopScanner();
      setStatus('error');
      setMessage('QR tidak dikenali sebagai QR check-in Iron Hub.');
      processingRef.current = false;
      return;
    }
    setStatus('processing');
    setMessage('QR ditemukan. Memproses check-in...');
    await stopScanner();
    try {
      const result = await api('/api/member/checkins', { method: 'POST', body: JSON.stringify({ token }) });
      setStatus('success');
      setMessage(result.message);
      notify(result.message);
    } catch (error) {
      setStatus('error');
      setMessage(error.message);
      notify(error.message, 'error');
    } finally {
      processingRef.current = false;
    }
  }

  async function startScanner() {
    if (!window.isSecureContext) {
      setStatus('error');
      setMessage('Kamera live diblokir pada koneksi HTTP. Gunakan tombol “Scan dengan Kamera”, atau buka aplikasi melalui HTTPS.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error');
      setMessage('Kamera live diblokir karena aplikasi dibuka melalui HTTP. Gunakan tombol “Scan dengan Kamera” di bawah, atau jalankan aplikasi melalui HTTPS.');
      return;
    }
    await stopScanner();
    setStatus('starting');
    setMessage('Meminta izin kamera...');
    try {
      const scanner = new Html5Qrcode(readerId, { verbose: false });
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 }, aspectRatio: 1 },
        processResult,
        () => {}
      );
      setStatus('scanning');
      setMessage('Kamera aktif. Posisikan QR di dalam kotak pemindai.');
    } catch (error) {
      await stopScanner();
      setStatus('error');
      setMessage(error?.message || 'Kamera tidak dapat dibuka. Pastikan izin kamera diberikan.');
    }
  }

  async function scanCapturedImage(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await stopScanner();
    setStatus('processing');
    setMessage('Membaca QR dari foto...');
    try {
      const scanner = new Html5Qrcode(readerId, { verbose: false });
      scannerRef.current = scanner;
      const decodedText = await scanner.scanFile(file, true);
      await processResult(decodedText);
    } catch (error) {
      setStatus('error');
      setMessage('QR tidak terbaca dari foto. Ambil gambar lebih dekat, terang, dan tidak buram.');
      processingRef.current = false;
      await stopScanner();
    }
  }

  if (membershipRemote.loading) return <Loading />;
  if (membershipRemote.error) return <ErrorState message={membershipRemote.error} />;
  if (membershipRemote.data?.membership?.status !== 'active') {
    const membership = membershipRemote.data?.membership;
    return (
      <div className="page member-page scanner-page">
        <Header title="Check-in Tidak Tersedia" subtitle="Membership harus aktif sebelum QR dapat dipindai." />
        <section className="scanner-panel membership-blocked">
          <div className="gym-status-symbol">!</div>
          <p className="eyebrow">MEMBERSHIP TIDAK AKTIF</p>
          <h2>Perpanjang Membership Dahulu</h2>
          <p>Masa aktif berakhir pada {formatDate(membership?.endDate)}. Demi keamanan akses, sistem menolak check-in dari akun yang sudah tidak aktif.</p>
          <button className="btn primary" type="button" onClick={() => setView('membership')}>Pilih Paket Membership</button>
          <button className="btn ghost" type="button" onClick={() => setView('home')}>Kembali ke Dashboard</button>
        </section>
      </div>
    );
  }

  return (
    <div className="page member-page scanner-page">
      <Header title="Scan QR Check-in" subtitle="Scan langsung dari aplikasi tanpa keluar ke kamera browser lain." />
      <section className={`scanner-panel ${status}`}>
        <div className="scanner-heading"><span className="scanner-icon">▦</span><div><b>{status === 'success' ? 'Check-in Berhasil' : 'Pemindai QR'}</b><p>{message}</p></div></div>
        {!window.isSecureContext && <div className="secure-warning"><b>Koneksi belum aman</b><span>Alamat HTTP pada jaringan lokal biasanya memblokir kamera live. Tombol kamera foto tetap dapat dipakai.</span></div>}
        <div id={readerId} className="qr-reader" />
        {status === 'success' ? (
          <div className="scanner-success-actions"><button className="btn primary wide" type="button" onClick={() => setView('gym-status')}>Lihat Status di Gym</button><button className="btn ghost wide" type="button" onClick={() => { setStatus('idle'); setMessage('Tekan tombol mulai lalu arahkan kamera ke QR check-in gym.'); }}>Scan Ulang</button></div>
        ) : (
          <div className="scanner-actions">
            {status === 'scanning'
              ? <button className="btn ghost" type="button" onClick={async () => { await stopScanner(); setStatus('idle'); setMessage('Pemindai dihentikan.'); }}>Hentikan Kamera</button>
              : <button className="btn primary" type="button" onClick={startScanner} disabled={status === 'starting' || status === 'processing'}>{status === 'starting' ? 'Membuka Kamera...' : 'Mulai Scan Live'}</button>}
            <label className="btn ghost capture-button">
              Scan dengan Kamera
              <input type="file" accept="image/*" capture="environment" onChange={scanCapturedImage} disabled={status === 'processing'} />
            </label>
            <label className="btn ghost capture-button">
              Pilih Foto QR
              <input type="file" accept="image/*" onChange={scanCapturedImage} disabled={status === 'processing'} />
            </label>
          </div>
        )}
        <small className="scanner-help">Kamera live memerlukan HTTPS. Pada jaringan lokal HTTP, pilih “Scan dengan Kamera” agar kamera ponsel terbuka dan QR diproses di aplikasi.</small>
      </section>
    </div>
  );
}

function MemberCheckinPage({ user, token, logout, notify }) {
  const [state, setState] = useState({ loading: false, done: false, message: '' });
  async function confirm() {
    setState({ loading: true, done: false, message: '' });
    try {
      const result = await api('/api/member/checkins', { method: 'POST', body: JSON.stringify({ token }) });
      setState({ loading: false, done: true, message: result.message });
      notify(result.message);
    } catch (error) { setState({ loading: false, done: false, message: error.message }); }
  }
  function goHome() { window.location.href = window.location.origin; }
  return <div className="scan-page"><div className="scan-card"><div className="brand-mark large"><span>IH</span></div><p className="eyebrow">GYM ENTRANCE</p><h1>Check-in</h1><p>Halo <b>{user.fullName}</b>. Pastikan kamu berada di area gym sebelum mengonfirmasi.</p><div className={`scan-status ${state.done ? 'done' : ''}`}>{state.done ? '✓' : '▦'}</div>{state.message && <div className={`alert ${state.done ? 'success' : 'error'}`}>{state.message}</div>}{!state.done && <button className="btn primary wide" disabled={state.loading} onClick={confirm}>{state.loading ? 'Memproses...' : 'Konfirmasi Check-in'}</button>}<button className="btn ghost wide" onClick={goHome}>Kembali ke Aplikasi</button><button className="text-button" onClick={logout}>Keluar akun</button><small>Setelah latihan, buka status “Sedang di Gym” untuk checkout. Jika lupa, checkout otomatis setelah 12 jam.</small></div></div>;
}

function AdminRouter({ view, notify }) {
  if (view === 'members') return <AdminMembers notify={notify} />;
  if (view === 'plans') return <AdminPlans notify={notify} />;
  if (view === 'renewals') return <AdminRenewals notify={notify} />;
  if (view === 'notifications') return <AdminNotifications notify={notify} />;
  if (view === 'qr') return <AdminQr />;
  return <AdminDashboard />;
}

function AdminDashboard() {
  const [refresh, setRefresh] = useState(0);
  useEffect(() => { const id = setInterval(() => setRefresh((value) => value + 1), 20000); return () => clearInterval(id); }, []);
  const remote = useRemote('/api/admin/dashboard', refresh);
  if (remote.loading) return <Loading />;
  if (remote.error) return <ErrorState message={remote.error} />;
  const { stats, occupancy, recentInside } = remote.data;
  return (
    <div className="page admin-page">
      <Header title="Dashboard Admin" subtitle={`Ringkasan operasional hari ini • ${formatDate(new Date(), true)}`} />
      <div className="stat-grid">
        <StatCard label="Member Aktif" value={stats.activeMembers} note="membership aktif" />
        <StatCard label="Sedang di Gym" value={`${stats.insideNow}/${occupancy.capacity}`} note={`${occupancy.label} • ${occupancy.percent}% kapasitas`} accent />
        <StatCard label="Akan Habis" value={stats.expiringSoon} note="dalam 7 hari" />
        <StatCard label="Menunggu Approval" value={stats.pendingRenewals} note="bukti pembayaran" warning />
      </div>
      <section className={`admin-occupancy-banner ${occupancy.level}`}>
        <div><p className="eyebrow">OCCUPANCY TRACKER</p><h3>{occupancy.current} orang sedang berada di gym</h3><p>{occupancy.available} tempat masih tersedia dari kapasitas {occupancy.capacity} orang.</p></div>
        <div className="occupancy-meter"><div><span style={{ width: `${occupancy.percent}%` }} /></div><b>{occupancy.percent}%</b></div>
      </section>
      <section className="panel">
        <SectionTitle title="Member Sedang di Gym" action={`${stats.insideNow} orang`} />
        <div className="table-wrap"><table><thead><tr><th>Member</th><th>Check-in</th><th>Checkout Otomatis</th><th>Status</th></tr></thead><tbody>{recentInside.length ? recentInside.map((item) => <tr key={item.id}><td><MemberCell name={item.memberName} code={item.memberCode} /></td><td>{formatDate(item.checkinAt, true)}</td><td>{formatDate(item.checkoutAt, true)}</td><td><StatusBadge status="inside" /></td></tr>) : <tr><td colSpan="4"><Empty text="Belum ada member yang sedang berada di gym." /></td></tr>}</tbody></table></div>
      </section>
    </div>
  );
}

function AdminMembers({ notify }) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [inactiveFilter, setInactiveFilter] = useState('all');
  const [refresh, setRefresh] = useState(0);
  const remote = useRemote(`/api/admin/members?search=${encodeURIComponent(query)}&inactive=${inactiveFilter}`, refresh);
  const plans = useRemote('/api/plans');
  const [addOpen, setAddOpen] = useState(false);
  const [extendMember, setExtendMember] = useState(null);
  const [deleteMember, setDeleteMember] = useState(null);
  useEffect(() => { const id = setTimeout(() => setQuery(search), 300); return () => clearTimeout(id); }, [search]);
  if (remote.loading || plans.loading) return <Loading />;
  if (remote.error || plans.error) return <ErrorState message={remote.error || plans.error} />;
  return (
    <div className="page admin-page">
      <Header title="Member Directory" subtitle="Pantau member aktif dan lihat berapa lama member sudah tidak aktif. Akun nonaktif lebih dari 60 hari diberi tanda khusus." action={<button className="btn primary" onClick={() => setAddOpen(true)}>+ Tambah Member</button>} />
      <div className="toolbar member-toolbar">
        <input className="search-input" placeholder="Cari nama, email, atau kode member..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="filter-select" value={inactiveFilter} onChange={(e) => setInactiveFilter(e.target.value)}>
          <option value="all">Semua member</option>
          <option value="expired">Membership tidak aktif</option>
          <option value="over60">Nonaktif lebih dari 60 hari</option>
        </select>
        <span>{remote.data.members.length} member</span>
      </div>
      <section className="panel">
        <div className="table-wrap"><table><thead><tr><th>Member</th><th>Paket</th><th>Berakhir</th><th>Status</th><th>Lama Nonaktif</th><th>Terakhir Check-in</th><th>Aksi</th></tr></thead><tbody>
          {remote.data.members.length ? remote.data.members.map((member) => (
            <tr key={member.id} className={member.membership?.deletionRecommended ? 'stale-member-row' : ''}>
              <td><MemberCell name={member.fullName} code={member.memberCode} email={member.email} /></td>
              <td>{member.membership?.planName || '-'}</td>
              <td>{formatDate(member.membership?.endDate)}</td>
              <td><StatusBadge status={member.membership?.status || 'expired'} /></td>
              <td><InactiveMemberStatus membership={member.membership} /></td>
              <td>{formatDate(member.lastCheckin, true)}</td>
              <td><div className="member-actions"><button className="btn compact ghost" onClick={() => setExtendMember(member)}>Perpanjang</button><button className={`btn compact danger ${member.membership?.deletionRecommended ? 'recommended-delete' : ''}`} onClick={() => setDeleteMember(member)}>Hapus</button></div></td>
            </tr>
          )) : <tr><td colSpan="7"><Empty text="Member tidak ditemukan." /></td></tr>}
        </tbody></table></div>
      </section>
      {addOpen && <AddMemberModal plans={plans.data.plans} notify={notify} onClose={() => setAddOpen(false)} onSaved={(message) => { notify(message); setAddOpen(false); setRefresh((v) => v + 1); }} />}
      {extendMember && <ExtendModal member={extendMember} plans={plans.data.plans} notify={notify} onClose={() => setExtendMember(null)} onSaved={(message) => { notify(message); setExtendMember(null); setRefresh((v) => v + 1); }} />}
      {deleteMember && <DeleteMemberModal member={deleteMember} notify={notify} onClose={() => setDeleteMember(null)} onDeleted={(message) => { notify(message); setDeleteMember(null); setRefresh((v) => v + 1); }} />}
    </div>
  );
}

function InactiveMemberStatus({ membership }) {
  if (!membership || membership.status === 'expired') {
    const days = membership?.inactiveDays || 0;
    return <div className={`inactive-status ${days >= 60 ? 'overdue' : ''}`}><b>{days} hari</b><small>{days >= 60 ? 'Disarankan ditinjau untuk dihapus' : 'Belum melewati 2 bulan'}</small></div>;
  }
  return <span className="inactive-active">—</span>;
}

function AddMemberModal({ plans, onClose, onSaved, notify }) {
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '', planId: plans[0]?.id || '' });
  const [loading, setLoading] = useState(false);
  async function submit(e) { e.preventDefault(); setLoading(true); try { const result = await api('/api/admin/members', { method: 'POST', body: JSON.stringify(form) }); onSaved(result.message); } catch (error) { notify(error.message, 'error'); } finally { setLoading(false); } }
  return <Modal title="Tambah Member Baru" onClose={onClose}><form onSubmit={submit} className="modal-form"><Field label="Nama Lengkap" value={form.fullName} onChange={(v) => setForm({ ...form, fullName: v })} required /><Field label="Email" type="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} required /><Field label="Nomor HP" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} /><Field label="Password Awal" type="password" value={form.password} onChange={(v) => setForm({ ...form, password: v })} required hint="Minimal 8 karakter" /><SelectField label="Paket Awal" value={form.planId} onChange={(v) => setForm({ ...form, planId: Number(v) })} options={plans.map((p) => [p.id, `${p.name} (${p.durationLabel}) — ${formatMoney(p.price)}`])} /><div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Batal</button><button className="btn primary" disabled={loading}>{loading ? 'Menyimpan...' : 'Simpan Member'}</button></div></form></Modal>;
}

function ExtendModal({ member, plans, onClose, onSaved, notify }) {
  const [planId, setPlanId] = useState(plans[0]?.id || '');
  const [loading, setLoading] = useState(false);
  async function submit(e) { e.preventDefault(); setLoading(true); try { const result = await api(`/api/admin/members/${member.id}/extend`, { method: 'POST', body: JSON.stringify({ planId: Number(planId) }) }); onSaved(result.message); } catch (error) { notify(error.message, 'error'); } finally { setLoading(false); } }
  return <Modal title="Perpanjang Membership" onClose={onClose}><form onSubmit={submit} className="modal-form"><div className="highlight-member"><MemberCell name={member.fullName} code={member.memberCode} /><small>Masa aktif saat ini: {formatDate(member.membership?.endDate)}</small></div><SelectField label="Pilih Durasi Perpanjangan" value={planId} onChange={setPlanId} options={plans.map((p) => [p.id, `${p.name} (${p.durationLabel}) — ${formatMoney(p.price)}`])} /><p className="form-note">Durasi baru ditambahkan setelah tanggal berakhir saat ini. Jika sudah kedaluwarsa, perpanjangan dimulai hari ini.</p><div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Batal</button><button className="btn primary" disabled={loading}>{loading ? 'Memproses...' : 'Perpanjang'}</button></div></form></Modal>;
}

function DeleteMemberModal({ member, onClose, onDeleted, notify }) {
  const [loading, setLoading] = useState(false);
  async function removeMember() {
    setLoading(true);
    try {
      const result = await api(`/api/admin/members/${member.id}`, { method: 'DELETE' });
      onDeleted(result.message);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setLoading(false);
    }
  }
  return (
    <Modal title="Hapus Member" onClose={onClose}>
      <div className="delete-member-confirm">
        <div className="decision-banner reject"><span>!</span><div><b>Data member akan dihapus permanen</b><p>{member.fullName} • {member.memberCode}</p></div></div>
        <p>Membership, riwayat check-in, pengajuan perpanjangan, foto profil, dan bukti pembayaran milik member ini ikut dihapus. Tindakan ini tidak dapat dibatalkan.</p>
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose} disabled={loading}>Batal</button><button type="button" className="btn danger" onClick={removeMember} disabled={loading}>{loading ? 'Menghapus...' : 'Ya, Hapus Permanen'}</button></div>
      </div>
    </Modal>
  );
}


function AdminPlans({ notify }) {
  const [refresh, setRefresh] = useState(0);
  const plansRemote = useRemote('/api/admin/plans', refresh);
  const settingsRemote = useRemote('/api/admin/settings', refresh);
  const [editing, setEditing] = useState(null);
  const [deactivating, setDeactivating] = useState(null);
  const [capacity, setCapacity] = useState('40');
  const [savingCapacity, setSavingCapacity] = useState(false);

  useEffect(() => {
    if (settingsRemote.data?.gymCapacity) setCapacity(String(settingsRemote.data.gymCapacity));
  }, [settingsRemote.data]);

  if (plansRemote.loading || settingsRemote.loading) return <Loading />;
  if (plansRemote.error || settingsRemote.error) return <ErrorState message={plansRemote.error || settingsRemote.error} />;

  async function saveCapacity(event) {
    event.preventDefault();
    setSavingCapacity(true);
    try {
      const result = await api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ gymCapacity: Number(capacity) }) });
      notify(result.message);
      setRefresh((value) => value + 1);
    } catch (error) { notify(error.message, 'error'); }
    finally { setSavingCapacity(false); }
  }

  async function deactivatePlan() {
    if (!deactivating) return;
    try {
      const result = await api(`/api/admin/plans/${deactivating.id}`, { method: 'DELETE' });
      notify(result.message);
      setDeactivating(null);
      setRefresh((value) => value + 1);
    } catch (error) { notify(error.message, 'error'); }
  }

  return (
    <div className="page admin-page">
      <Header title="Paket Membership" subtitle="Admin dapat membuat kategori, menentukan jangka waktu, mengubah harga, dan menonaktifkan paket." action={<button className="btn primary" onClick={() => setEditing({})}>+ Buat Paket</button>} />
      <section className="panel capacity-setting-card">
        <div><p className="eyebrow">PENGATURAN OCCUPANCY</p><h3>Kapasitas Maksimum Gym</h3><p>Angka ini dipakai untuk menghitung status sepi, ramai, hampir penuh, atau penuh pada dashboard member.</p></div>
        <form onSubmit={saveCapacity}><label className="field"><span>Kapasitas (orang)</span><input type="number" min="1" max="5000" value={capacity} onChange={(e) => setCapacity(e.target.value)} required /></label><button className="btn primary" disabled={savingCapacity}>{savingCapacity ? 'Menyimpan...' : 'Simpan Kapasitas'}</button></form>
      </section>
      <section className="panel">
        <SectionTitle title="Daftar Paket" action={`${plansRemote.data.plans.length} paket`} />
        <div className="table-wrap"><table><thead><tr><th>Nama Paket</th><th>Kategori</th><th>Jangka Waktu</th><th>Harga</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
          {plansRemote.data.plans.map((plan) => <tr key={plan.id} className={!plan.isActive ? 'inactive-plan-row' : ''}><td><b>{plan.name}</b><small className="table-subtext">{plan.description || 'Tanpa deskripsi'}</small></td><td>{plan.category}</td><td>{plan.durationLabel}</td><td>{formatMoney(plan.price)}</td><td><StatusBadge status={plan.isActive ? 'active' : 'inactive'} /></td><td><div className="member-actions"><button className="btn compact ghost" onClick={() => setEditing(plan)}>Edit</button>{plan.isActive && <button className="btn compact danger" onClick={() => setDeactivating(plan)}>Nonaktifkan</button>}</div></td></tr>)}
        </tbody></table></div>
      </section>
      {editing && <PlanEditorModal plan={editing.id ? editing : null} notify={notify} onClose={() => setEditing(null)} onSaved={(message) => { notify(message); setEditing(null); setRefresh((value) => value + 1); }} />}
      {deactivating && <Modal title="Nonaktifkan Paket" onClose={() => setDeactivating(null)}><div className="delete-member-confirm"><div className="decision-banner reject"><span>!</span><div><b>Paket tidak lagi tampil untuk member baru</b><p>{deactivating.name} • {formatMoney(deactivating.price)}</p></div></div><p>Membership lama dan riwayat pembayaran tidak akan terhapus. Paket dapat diaktifkan kembali melalui menu Edit.</p><div className="modal-actions"><button className="btn ghost" onClick={() => setDeactivating(null)}>Batal</button><button className="btn danger" onClick={deactivatePlan}>Ya, Nonaktifkan</button></div></div></Modal>}
    </div>
  );
}

function PlanEditorModal({ plan, onClose, onSaved, notify }) {
  const [form, setForm] = useState({
    name: plan?.name || '',
    category: plan?.category || 'Reguler',
    durationValue: plan?.durationValue || 1,
    durationUnit: plan?.durationUnit || 'months',
    price: plan?.price || 0,
    description: plan?.description || '',
    benefitsText: (plan?.benefits || []).join('\n'),
    isActive: plan?.isActive ?? true
  });
  const [loading, setLoading] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    const payload = {
      ...form,
      durationValue: Number(form.durationValue),
      price: Number(form.price),
      benefits: form.benefitsText.split(/\n|,/).map((item) => item.trim()).filter(Boolean)
    };
    delete payload.benefitsText;
    try {
      const result = await api(plan ? `/api/admin/plans/${plan.id}` : '/api/admin/plans', { method: plan ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
      onSaved(result.message);
    } catch (error) { notify(error.message, 'error'); }
    finally { setLoading(false); }
  }
  return (
    <Modal title={plan ? 'Edit Paket Membership' : 'Buat Paket Membership'} onClose={onClose}>
      <form className="modal-form plan-editor-form" onSubmit={submit}>
        <Field label="Nama Paket" value={form.name} onChange={(value) => setForm({ ...form, name: value })} required />
        <Field label="Kategori" value={form.category} onChange={(value) => setForm({ ...form, category: value })} required hint="Contoh: Reguler, Student, Premium, Corporate" />
        <div className="form-row"><Field label="Jangka Waktu" type="number" value={form.durationValue} onChange={(value) => setForm({ ...form, durationValue: value })} required /><SelectField label="Satuan" value={form.durationUnit} onChange={(value) => setForm({ ...form, durationUnit: value })} options={[["days", "Hari"], ["weeks", "Minggu"], ["months", "Bulan"]]} /></div>
        <Field label="Harga" type="number" value={form.price} onChange={(value) => setForm({ ...form, price: value })} required hint="Masukkan angka tanpa titik atau Rp" />
        <label className="field"><span>Deskripsi</span><textarea rows="3" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Penjelasan singkat paket..." /></label>
        <label className="field"><span>Benefit Paket</span><textarea rows="4" value={form.benefitsText} onChange={(e) => setForm({ ...form, benefitsText: e.target.value })} placeholder="Satu benefit per baris" /></label>
        {plan && <label className="checkbox-field"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /><span>Tampilkan paket ini kepada member</span></label>}
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Batal</button><button className="btn primary" disabled={loading}>{loading ? 'Menyimpan...' : plan ? 'Simpan Perubahan' : 'Buat Paket'}</button></div>
      </form>
    </Modal>
  );
}

function AdminNotifications({ notify }) {
  const [refresh, setRefresh] = useState(0);
  const remote = useRemote('/api/admin/notifications', refresh);
  const members = useRemote('/api/admin/members?search=&inactive=all');
  const [createOpen, setCreateOpen] = useState(false);
  const [removeItem, setRemoveItem] = useState(null);
  if (remote.loading || members.loading) return <Loading />;
  if (remote.error || members.error) return <ErrorState message={remote.error || members.error} />;

  async function removeNotification() {
    if (!removeItem) return;
    try {
      const result = await api(`/api/admin/notifications/${removeItem.id}`, { method: 'DELETE' });
      notify(result.message);
      setRemoveItem(null);
      setRefresh((value) => value + 1);
    } catch (error) { notify(error.message, 'error'); }
  }

  return (
    <div className="page admin-page">
      <Header title="Notifikasi Pintar" subtitle="Kirim atau jadwalkan pengingat kelas, masa aktif membership, informasi tagihan, dan promo paket." action={<button className="btn primary" onClick={() => setCreateOpen(true)}>+ Buat Notifikasi</button>} />
      <div className="notification-admin-grid">
        {remote.data.notifications.length ? remote.data.notifications.map((item) => (
          <article className={`admin-notification-card ${!item.isActive ? 'disabled' : ''}`} key={item.id}>
            <div className="admin-notification-top"><span className={`notification-type-icon ${item.type}`}>{notificationIcon(item.type)}</span><div><small>{notificationTypeLabel(item.type)} • {formatDate(item.scheduledAt, true)}</small><h3>{item.title}</h3></div><StatusBadge status={item.isActive ? (new Date(item.scheduledAt) > new Date() ? 'scheduled' : 'sent') : 'inactive'} /></div>
            <p>{item.message}</p>
            <div className="notification-target"><span>Target</span><b>{item.audience === 'all' ? 'Semua member' : item.memberName || 'Member tertentu'}</b></div>
            {item.isActive && <button className="btn compact danger" onClick={() => setRemoveItem(item)}>Nonaktifkan</button>}
          </article>
        )) : <div className="panel"><Empty text="Belum ada notifikasi." /></div>}
      </div>
      {createOpen && <NotificationEditorModal members={members.data.members} notify={notify} onClose={() => setCreateOpen(false)} onSaved={(message) => { notify(message); setCreateOpen(false); setRefresh((value) => value + 1); }} />}
      {removeItem && <Modal title="Nonaktifkan Notifikasi" onClose={() => setRemoveItem(null)}><div className="delete-member-confirm"><div className="decision-banner reject"><span>!</span><div><b>Notifikasi tidak akan tampil lagi</b><p>{removeItem.title}</p></div></div><div className="modal-actions"><button className="btn ghost" onClick={() => setRemoveItem(null)}>Batal</button><button className="btn danger" onClick={removeNotification}>Nonaktifkan</button></div></div></Modal>}
    </div>
  );
}

function NotificationEditorModal({ members, onClose, onSaved, notify }) {
  const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [form, setForm] = useState({ type: 'promo', audience: 'all', userId: members[0]?.id || '', title: '', message: '', scheduledAt: nowLocal });
  const [loading, setLoading] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    try {
      const payload = { ...form, userId: form.audience === 'specific' ? form.userId : null, scheduledAt: new Date(form.scheduledAt).toISOString() };
      const result = await api('/api/admin/notifications', { method: 'POST', body: JSON.stringify(payload) });
      onSaved(result.message);
    } catch (error) { notify(error.message, 'error'); }
    finally { setLoading(false); }
  }
  return (
    <Modal title="Buat Notifikasi" onClose={onClose}>
      <form className="modal-form notification-editor" onSubmit={submit}>
        <div className="form-row"><SelectField label="Jenis Notifikasi" value={form.type} onChange={(value) => setForm({ ...form, type: value })} options={[["class", "Pengingat Kelas"], ["billing", "Jatuh Tempo / Membership"], ["promo", "Promo Paket"], ["system", "Informasi Sistem"]]} /><SelectField label="Target" value={form.audience} onChange={(value) => setForm({ ...form, audience: value })} options={[["all", "Semua Member"], ["specific", "Member Tertentu"]]} /></div>
        {form.audience === 'specific' && <SelectField label="Pilih Member" value={form.userId} onChange={(value) => setForm({ ...form, userId: value })} options={members.map((member) => [member.id, `${member.fullName} — ${member.memberCode}`])} />}
        <Field label="Judul" value={form.title} onChange={(value) => setForm({ ...form, title: value })} required />
        <label className="field"><span>Pesan</span><textarea rows="5" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Tulis pesan yang mudah dipahami member..." required /></label>
        <label className="field"><span>Waktu Kirim</span><input type="datetime-local" value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} required /><small>Gunakan waktu sekarang untuk mengirim langsung.</small></label>
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Batal</button><button className="btn primary" disabled={loading}>{loading ? 'Menyimpan...' : 'Kirim / Jadwalkan'}</button></div>
      </form>
    </Modal>
  );
}


function AdminRenewals({ notify }) {
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState('pending');
  const [decision, setDecision] = useState(null);
  const remote = useRemote(`/api/admin/renewals?status=${filter}`, refresh);
  if (remote.loading) return <Loading />;
  if (remote.error) return <ErrorState message={remote.error} />;

  async function submitDecision(note) {
    if (!decision) return;
    const { item, type } = decision;
    try {
      const result = await api(`/api/admin/renewals/${item.id}/${type}`, { method: 'POST', body: JSON.stringify({ adminNote: note }) });
      notify(result.message);
      setDecision(null);
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  return (
    <div className="page admin-page">
      <Header title="Approval Perpanjangan" subtitle="Verifikasi bukti pembayaran sebelum memperpanjang masa aktif member." />
      <div className="filter-tabs">{['pending', 'approved', 'rejected'].map((value) => <button key={value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{value === 'pending' ? 'Menunggu' : value === 'approved' ? 'Disetujui' : 'Ditolak'}</button>)}</div>
      <div className="approval-grid">
        {remote.data.renewals.length ? remote.data.renewals.map((item) => (
          <article className="approval-card" key={item.id}>
            <div className="approval-top"><MemberCell name={item.memberName} code={item.memberCode} /><StatusBadge status={item.status} /></div>
            <div className="approval-details"><InfoRow label="Paket" value={item.planName} /><InfoRow label="Nominal" value={formatMoney(item.amount)} /><InfoRow label="Metode" value={item.paymentMethod === 'qris' ? 'QRIS' : `Transfer ${item.bankName || ''}`} /><InfoRow label="Dikirim" value={formatDate(item.createdAt, true)} /></div>
            {item.proofUrl && <a className="proof-link" href={assetUrl(item.proofUrl)} target="_blank" rel="noreferrer">Lihat Bukti Pembayaran ↗</a>}
            {item.adminNote && <p className="admin-note">{item.adminNote}</p>}
            {item.status === 'pending' && <div className="approval-actions"><button className="btn danger" onClick={() => setDecision({ item, type: 'reject' })}>Tolak</button><button className="btn primary" onClick={() => setDecision({ item, type: 'approve' })}>Setujui & Perpanjang</button></div>}
          </article>
        )) : <div className="panel"><Empty text="Tidak ada data pada status ini." /></div>}
      </div>
      {decision && <ApprovalDecisionModal decision={decision} onClose={() => setDecision(null)} onConfirm={submitDecision} />}
    </div>
  );
}

function ApprovalDecisionModal({ decision, onClose, onConfirm }) {
  const approving = decision.type === 'approve';
  const [note, setNote] = useState(approving ? 'Pembayaran terverifikasi.' : 'Bukti pembayaran belum dapat diverifikasi.');
  const [loading, setLoading] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    await onConfirm(note);
    setLoading(false);
  }
  return (
    <Modal title={approving ? 'Setujui Pembayaran' : 'Tolak Pembayaran'} onClose={onClose}>
      <form className="decision-form" onSubmit={submit}>
        <div className={`decision-banner ${approving ? 'approve' : 'reject'}`}><span>{approving ? '✓' : '!'}</span><div><b>{approving ? 'Membership akan langsung diperpanjang' : 'Pengajuan akan ditandai ditolak'}</b><p>{decision.item.memberName} • {decision.item.planName} • {formatMoney(decision.item.amount)}</p></div></div>
        <label className="field"><span>{approving ? 'Catatan approval (opsional)' : 'Alasan penolakan'}</span><textarea value={note} onChange={(event) => setNote(event.target.value)} rows="4" required={!approving} placeholder="Tulis catatan untuk member..." /></label>
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Batal</button><button className={`btn ${approving ? 'primary' : 'danger'}`} disabled={loading || (!approving && !note.trim())}>{loading ? 'Memproses...' : approving ? 'Ya, Setujui' : 'Ya, Tolak'}</button></div>
      </form>
    </Modal>
  );
}

function AdminQr() {
  const remote = useRemote('/api/admin/checkin-qr');
  if (remote.loading) return <Loading />;
  if (remote.error) return <ErrorState message={remote.error} />;
  return <div className="page admin-page"><Header title="QR Check-in Gym" subtitle="Tampilkan atau cetak QR ini di pintu masuk. Member memindai menggunakan kamera ponsel." /><div className="qr-layout"><section className="qr-card"><div className="qr-white"><QRCodeSVG value={remote.data.checkinUrl} size={280} level="H" includeMargin /></div><p className="eyebrow">SCAN TO CHECK-IN</p><h2>IRON HUB</h2><p>Checkout manual tersedia, dengan batas otomatis {remote.data.autoCheckoutHours} jam.</p></section><section className="panel qr-instructions"><SectionTitle title="Cara Kerja" /><ol><li>Admin menampilkan atau mencetak QR ini di area pintu masuk.</li><li>Member memindai QR dengan kamera ponsel dan login.</li><li>Member menekan tombol konfirmasi check-in.</li><li>Dashboard admin langsung menambah jumlah orang yang sedang di gym.</li><li>Setelah latihan, member membuka status “Sedang di Gym” lalu menekan checkout.</li><li>Jika lupa, sistem checkout otomatis maksimal 12 jam setelah check-in.</li></ol><div className="url-box"><small>URL Check-in</small><code>{remote.data.checkinUrl}</code><button className="btn ghost compact" onClick={() => navigator.clipboard?.writeText(remote.data.checkinUrl)}>Salin URL</button></div></section></div></div>;
}

function Header({ title, subtitle, action }) { return <header className="page-header"><div><p className="eyebrow">IRON HUB SYSTEM</p><h1>{title}</h1><p>{subtitle}</p></div>{action}</header>; }
function SectionTitle({ title, action, onAction }) { return <div className="section-title"><h3>{title}</h3>{action && <button type="button" onClick={onAction}>{action}</button>}</div>; }
function StatCard({ label, value, note, accent, warning }) { return <article className={`stat-card ${accent ? 'accent' : ''} ${warning ? 'warning' : ''}`}><small>{label}</small><b>{value}</b><p>{note}</p></article>; }
function VisitRow({ item }) { const statusText = item.isInside ? 'Sedang berada di gym' : item.checkoutMethod === 'manual' ? 'Sudah checkout' : 'Checkout otomatis'; return <div className="visit-row"><span className="visit-icon">{item.isInside ? '●' : '✓'}</span><div><b>{formatDate(item.checkinAt, true)}</b><small>{statusText}</small></div><span>{item.isInside ? 'AKTIF' : formatDuration(item.checkinAt, item.checkoutAt)}</span></div>; }
function Avatar({ user, name, size = '' }) { const displayName = user?.fullName || name || ''; return <span className={`avatar ${size}`}>{user?.avatarUrl ? <img src={assetUrl(user.avatarUrl)} alt={`Foto ${displayName}`} /> : initials(displayName)}</span>; }
function MemberCell({ name, code, email }) { return <div className="member-cell"><Avatar name={name} /><span><b>{name}</b><small>{code}{email ? ` • ${email}` : ''}</small></span></div>; }
function InfoRow({ label, value }) { return <div className="info-row"><span>{label}</span><b>{value}</b></div>; }
function StatusBadge({ status }) { const labels = { active: 'Aktif', inactive: 'Nonaktif', expired: 'Kedaluwarsa', suspended: 'Ditangguhkan', pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', inside: 'Di Gym', checked_out: 'Sudah Checkout', auto_checked_out: 'Checkout Otomatis', scheduled: 'Terjadwal', sent: 'Terkirim' }; return <span className={`status-badge ${status}`}>{labels[status] || status}</span>; }
function Field({ label, value, onChange, type = 'text', required, hint }) { return <label className="field"><span>{label}</span><input type={type} value={value} onChange={(e) => onChange(e.target.value)} required={required} /><small>{hint}</small></label>; }
function SelectField({ label, value, onChange, options }) { return <label className="field"><span>{label}</span><select value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, text]) => <option value={v} key={v}>{text}</option>)}</select></label>; }
function Modal({ title, children, onClose }) { return <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="modal"><div className="modal-head"><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Tutup dialog">×</button></div>{children}</div></div>; }
function Loading() { return <div className="state-page"><div className="spinner" /><p>Memuat data...</p></div>; }
function ErrorState({ message }) { return <div className="state-page"><b>Data tidak dapat dimuat</b><p>{message}</p></div>; }
function Empty({ text }) { return <div className="empty"><span>○</span><p>{text}</p></div>; }

function notificationIcon(type) { return { class: '◷', billing: '◴', promo: '◆', system: 'i' }[type] || 'i'; }
function notificationTypeLabel(type) { return { class: 'Pengingat Kelas', billing: 'Membership & Tagihan', promo: 'Promo', system: 'Informasi Sistem' }[type] || 'Notifikasi'; }

function initials(name = '') { return name.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'IH'; }
function firstName(name = '') { return name.split(' ')[0] || 'Member'; }
function groupByMonth(items) { return items.reduce((acc, item) => { const key = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(new Date(item.checkinAt)); (acc[key] ||= []).push(item); return acc; }, {}); }
function formatDuration(start, end) { const minutes = Math.max(0, Math.round((new Date(end) - new Date(start)) / 60000)); const hours = Math.floor(minutes / 60); const rest = minutes % 60; return hours ? `${hours}j ${rest}m` : `${rest} min`; }
