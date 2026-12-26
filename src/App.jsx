import React, { useCallback, useEffect, useRef, useState } from 'react';
import { API, WS, IMAGE_COST, api, apiBinary, downscaleToJpeg, getToken, imageObjectUrl, setToken } from './api.js';

const fmt = (n) => Number(n || 0).toLocaleString('id-ID');
const giftIcon = (icon) => `/assets/gifts/giftpack_${String(icon).padStart(2, '0')}.png`;

// Badge level gambar 1..150 (sama seperti Android), satu sprite sheet
// 15x10 sel 64px: /assets/levels-sheet.webp
function LevelBadge({ level, size = 22 }) {
  const lv = Math.min(Math.max(Number(level) || 1, 1), 150);
  const col = (lv - 1) % 15;
  const row = Math.floor((lv - 1) / 15);
  return (
    <span title={`Level ${lv}`} style={{
      display: 'inline-block', width: size, height: size, verticalAlign: 'middle',
      backgroundImage: 'url(/assets/levels-sheet.webp)',
      backgroundSize: `${15 * size}px ${10 * size}px`,
      backgroundPosition: `${-col * size}px ${-row * size}px`,
    }} />
  );
}

// ---------- Notifikasi browser ----------
// Berfungsi selama tab terbuka (termasuk tab tersembunyi). Push saat
// tab tertutup butuh web-push/VAPID di server — belum ada di backend.
async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!document.hidden) return; // tab terlihat: toast saja cukup
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: '/assets/icon-192.png', badge: '/assets/icon-192.png' });
    else new Notification(title, { body, icon: '/assets/icon-192.png' });
  } catch { /* abaikan */ }
}

function MsgImage({ imageUrl }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    imageObjectUrl(imageUrl).then((u) => alive && setSrc(u)).catch(() => alive && setErr(true));
    return () => { alive = false; };
  }, [imageUrl]);
  if (err) return <span className="mut">[gambar tidak bisa dimuat]</span>;
  if (!src) return <span className="mut">[memuat gambar…]</span>;
  return <img className="photo" src={src} alt="Gambar terkirim" />;
}

function Msg({ m }) {
  if (m.kind === 'system') return <div className="msg sys">{m.body}</div>;
  return (
    <div className="msg">
      {m.fromAvatarUrl && (
        <img src={API + m.fromAvatarUrl} alt="" style={{
          width: 22, height: 22, borderRadius: '50%', objectFit: 'cover', verticalAlign: -5, marginRight: 5,
          border: m.fromFrameColor ? `2px solid ${m.fromFrameColor}` : '2px solid var(--line)',
        }} />
      )}
      <span className="u" style={m.fromNameColor ? { color: m.fromNameColor } : undefined}>
        {m.fromBadgeEmoji ? m.fromBadgeEmoji + ' ' : ''}{m.from}
      </span>{' '}
      {m.fromTitle && <span className="mut">[{m.fromTitle}] </span>}
      {m.fromLevel != null && m.fromLevel !== '' && <LevelBadge level={m.fromLevel} />}
      {m.body ? <>: {m.body}</> : null}
      {m.imageUrl && <MsgImage imageUrl={m.imageUrl} />}
    </div>
  );
}

// ---------- Kamera ----------
function CameraModal({ onCapture, onClose }) {
  const videoRef = useRef(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then((s) => { stream = s; if (videoRef.current) videoRef.current.srcObject = s; })
      .catch(() => setErr('Kamera tidak bisa dibuka. Periksa izin kamera di browser, atau pakai tombol pilih file.'));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);
  const shoot = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    canvas.getContext('2d').drawImage(v, 0, 0);
    canvas.toBlob((blob) => blob && onCapture(blob), 'image/jpeg', 0.9);
  };
  return (
    <div className="camwrap">
      {err ? <div className="err">{err}</div> : <video ref={videoRef} autoPlay playsInline muted />}
      <div className="row">
        <button className="btn" onClick={shoot} disabled={!!err}>📸 Ambil Foto</button>
        <button className="ghost" onClick={onClose}>Batal</button>
      </div>
    </div>
  );
}

// Tombol kamera + pilih file; onImage(blob) menerima JPEG hasil kecilkan.
function ImageButtons({ onImage, maxDim = 1280 }) {
  const fileRef = useRef(null);
  const [cam, setCam] = useState(false);
  const handle = async (blob) => {
    setCam(false);
    if (!blob) return;
    try { onImage(await downscaleToJpeg(blob, maxDim)); }
    catch (e) { alert(e.message); }
  };
  return (
    <>
      <button type="button" className="ghost iconbtn" title="Ambil foto dari kamera" onClick={() => setCam(true)}>📷</button>
      <button type="button" className="ghost iconbtn" title="Pilih gambar dari file" onClick={() => fileRef.current?.click()}>🖼️</button>
      <input ref={fileRef} type="file" accept="image/*" className="hidden"
        onChange={(e) => { handle(e.target.files?.[0]); e.target.value = ''; }} />
      {cam && <CameraModal onCapture={handle} onClose={() => setCam(false)} />}
    </>
  );
}

const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
function PlayCard({ code, held, onClick }) {
  if (!code) return <span className="playcard">🂠</span>;
  const rank = code.slice(0, -1), suit = code.slice(-1);
  const red = suit === 'H' || suit === 'D';
  return (
    <span className={`playcard ${red ? 'red' : ''} ${held ? 'hold' : ''}`}
      onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      {rank}{SUIT[suit] || suit}{held && <small>HOLD</small>}
    </span>
  );
}

// ---------- Tic Tac Toe (lawan bot) ----------
function TicTacToe() {
  const [board, setBoard] = useState(Array(9).fill(''));
  const [score, setScore] = useState({ x: 0, o: 0, d: 0 });
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  const winner = (b) => { for (const l of lines) if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[1]] === b[l[2]]) return b[l[0]]; return b.every(Boolean) ? 'draw' : null; };
  const w = winner(board);
  const move = (i) => {
    if (board[i] || w) return;
    const b = [...board]; b[i] = 'X';
    let res = winner(b);
    if (!res) {
      const empty = b.map((v, j) => v ? null : j).filter((v) => v != null);
      const pick = (mark) => { for (const j of empty) { const t = [...b]; t[j] = mark; if (winner(t) === mark) return j; } return null; };
      const j = pick('O') ?? pick('X') ?? (b[4] ? empty[Math.floor(Math.random() * empty.length)] : 4);
      b[j] = 'O'; res = winner(b);
    }
    setBoard(b);
    if (res) setScore((s) => ({ x: s.x + (res === 'X'), o: s.o + (res === 'O'), d: s.d + (res === 'draw') }));
  };
  return (
    <div className="card" style={{ textAlign: 'center' }}>
      <p className="mut" style={{ marginTop: 0 }}>Kamu ❌ lawan bot ⭕</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 84px)', gap: 8, justifyContent: 'center' }}>
        {board.map((v, i) => (
          <button key={i} onClick={() => move(i)} style={{ height: 84, fontSize: 40, background: 'var(--band)', borderRadius: 14 }}>
            {v === 'X' ? '❌' : v === 'O' ? '⭕' : ''}
          </button>
        ))}
      </div>
      <p className="mut">Skor {score.x} - {score.o} · Seri {score.d}</p>
      <p><b>{w === 'X' ? '🎉 Kamu menang!' : w === 'O' ? 'Bot menang. Coba lagi!' : w === 'draw' ? 'Seri!' : 'Giliranmu'}</b></p>
      <button className="btn2" onClick={() => setBoard(Array(9).fill(''))}>Main Lagi</button>
    </div>
  );
}

// ---------- Ular-ularan (Snake) ----------
function SnakeGame() {
  const ref = useRef(null);
  const st = useRef(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => +(localStorage.getItem('miggy_snake_best') || 0));
  const [playing, setPlaying] = useState(false);
  const N = 18;
  const reset = () => {
    st.current = { snake: [[9, 9], [8, 9], [7, 9]], dir: [1, 0], next: [1, 0], food: [13, 9], dead: false };
    setScore(0);
  };
  const draw = () => {
    const c = ref.current; if (!c || !st.current) return;
    const x = c.getContext('2d'); const cell = c.width / N;
    x.fillStyle = '#0a2a44'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#e53935';
    x.beginPath(); x.arc((st.current.food[0] + .5) * cell, (st.current.food[1] + .5) * cell, cell * .38, 0, 7); x.fill();
    st.current.snake.forEach(([sx, sy], i) => {
      x.fillStyle = i === 0 ? '#ed7d1a' : '#2e9e4f';
      x.fillRect(sx * cell + 1, sy * cell + 1, cell - 2, cell - 2);
    });
  };
  useEffect(() => { reset(); draw(); }, []);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      const s = st.current; s.dir = s.next;
      const head = [s.snake[0][0] + s.dir[0], s.snake[0][1] + s.dir[1]];
      if (head[0] < 0 || head[1] < 0 || head[0] >= N || head[1] >= N || s.snake.some(([a, b]) => a === head[0] && b === head[1])) {
        setPlaying(false); draw(); return;
      }
      s.snake.unshift(head);
      if (head[0] === s.food[0] && head[1] === s.food[1]) {
        setScore((v) => { const nv = v + 10; if (nv > best) { setBest(nv); localStorage.setItem('miggy_snake_best', nv); } return nv; });
        do { s.food = [Math.floor(Math.random() * N), Math.floor(Math.random() * N)]; }
        while (s.snake.some(([a, b]) => a === s.food[0] && b === s.food[1]));
      } else s.snake.pop();
      draw();
    }, 150);
    return () => clearInterval(t);
  }, [playing, best]);
  const turn = (dx, dy) => { const s = st.current; if (s && !(s.dir[0] === -dx && s.dir[1] === -dy)) s.next = [dx, dy]; };
  const btn = { width: 64, height: 56, fontSize: 24, background: 'var(--band)', borderRadius: 12 };
  return (
    <div className="card" style={{ textAlign: 'center' }}>
      <p className="mut" style={{ marginTop: 0 }}>Makan apel merah, jangan nabrak!</p>
      <canvas ref={ref} width={360} height={360} style={{ width: 'min(100%,360px)', borderRadius: 14 }} />
      <p className="mut">Skor {score} · Terbaik {best}</p>
      <div style={{ marginTop: 10 }}>
        {!playing && <button className="btn" onClick={() => { reset(); draw(); setPlaying(true); }}>▶️ Mulai</button>}
        {playing && <button className="ghost" onClick={() => setPlaying(false)}>⏸️ Jeda</button>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,64px)', gap: 6, justifyContent: 'center', marginTop: 10 }}>
        <span /><button style={btn} onClick={() => turn(0, -1)}>⬆️</button><span />
        <button style={btn} onClick={() => turn(-1, 0)}>⬅️</button>
        <button style={btn} onClick={() => turn(0, 1)}>⬇️</button>
        <button style={btn} onClick={() => turn(1, 0)}>➡️</button>
      </div>
    </div>
  );
}

// ---------- Bubble Pop versi Miggy (skor lokal) ----------
function BubblePop() {
  const ref = useRef(null);
  const st = useRef(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => +(localStorage.getItem('miggy_bubble_best') || 0));
  const [over, setOver] = useState(false);
  const COLS = 10, R = 18, W = COLS * R * 2, H = 480;
  const COLORS = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#8e24aa'];
  const pos = (r, c) => [R + c * R * 2 + (r % 2 ? R : 0), R + r * R * 1.72];
  const neighbors = (r, c) => {
    const d = r % 2 ? [[-1,0],[-1,1],[0,-1],[0,1],[1,0],[1,1]] : [[-1,-1],[-1,0],[0,-1],[0,1],[1,-1],[1,0]];
    return d.map(([dr, dc]) => [r + dr, c + dc]).filter(([a, b]) => a >= 0 && b >= 0 && b < COLS - (a % 2));
  };
  const reset = () => {
    const grid = [];
    for (let r = 0; r < 6; r++) { grid.push([]); for (let c = 0; c < COLS - (r % 2); c++) grid[r].push(Math.floor(Math.random() * 4)); }
    st.current = { grid, cur: Math.floor(Math.random() * 4), next: Math.floor(Math.random() * 4), shot: null, aim: null, shots: 0 };
    setScore(0); setOver(false);
  };
  const draw = () => {
    const cv = ref.current, s = st.current; if (!cv || !s) return;
    const x = cv.getContext('2d');
    x.fillStyle = '#0a2a44'; x.fillRect(0, 0, W, H);
    s.grid.forEach((row, r) => row.forEach((v, c) => {
      if (v == null) return; const [px, py] = pos(r, c);
      x.fillStyle = COLORS[v]; x.beginPath(); x.arc(px, py, R - 1, 0, 7); x.fill();
      x.fillStyle = 'rgba(255,255,255,.45)'; x.beginPath(); x.arc(px - 6, py - 6, 5, 0, 7); x.fill();
    }));
    x.strokeStyle = 'rgba(255,255,255,.25)'; x.setLineDash([4, 6]);
    x.beginPath(); x.moveTo(W / 2, H - 34);
    if (s.aim) x.lineTo(s.aim[0], s.aim[1]); else x.lineTo(W / 2, H - 110);
    x.stroke(); x.setLineDash([]);
    if (s.shot) { x.fillStyle = COLORS[s.shot.color]; x.beginPath(); x.arc(s.shot.x, s.shot.y, R - 1, 0, 7); x.fill(); }
    x.fillStyle = COLORS[s.cur]; x.beginPath(); x.arc(W / 2, H - 34, R - 1, 0, 7); x.fill();
    x.fillStyle = COLORS[s.next]; x.beginPath(); x.arc(W / 2 + 52, H - 26, 11, 0, 7); x.fill();
    x.fillStyle = '#fff'; x.font = '11px system-ui'; x.fillText('next', W / 2 + 40, H - 6);
  };
  useEffect(() => { reset(); draw(); }, []);
  const settle = (r, c) => {
    const s = st.current;
    while (s.grid.length <= r) s.grid.push(Array(COLS - (s.grid.length % 2)).fill(null));
    s.grid[r][c] = s.shot.color; s.shot = null;
    const color = s.grid[r][c], seen = new Set(), stack = [[r, c]], group = [];
    while (stack.length) {
      const [a, b] = stack.pop(), k = a + ',' + b;
      if (seen.has(k) || s.grid[a]?.[b] !== color) continue;
      seen.add(k); group.push([a, b]); neighbors(a, b).forEach((n) => stack.push(n));
    }
    let gained = 0;
    if (group.length >= 3) {
      group.forEach(([a, b]) => { s.grid[a][b] = null; }); gained += group.length * 10;
      const keep = new Set(), q = [];
      (s.grid[0] || []).forEach((v, cc) => { if (v != null) q.push([0, cc]); });
      while (q.length) {
        const [a, b] = q.pop(), k = a + ',' + b;
        if (keep.has(k) || s.grid[a]?.[b] == null) continue;
        keep.add(k); neighbors(a, b).forEach((n) => q.push(n));
      }
      s.grid.forEach((row, a) => row.forEach((v, b) => {
        if (v != null && !keep.has(a + ',' + b)) { s.grid[a][b] = null; gained += 20; }
      }));
    }
    if (gained) setScore((v) => { const nv = v + gained; if (nv > best) { setBest(nv); localStorage.setItem('miggy_bubble_best', nv); } return nv; });
    s.cur = s.next; s.next = Math.floor(Math.random() * 4);
    if (++s.shots % 8 === 0) {
      s.grid.unshift(Array(COLS).fill(null).map(() => Math.floor(Math.random() * 4)));
      s.grid.forEach((row, a) => { row.length = COLS - (a % 2); });
    }
    if (s.grid.some((row, a) => a > 11 && row.some((v) => v != null))) setOver(true);
    draw();
  };
  const shoot = (e) => {
    const s = st.current; if (!s || s.shot || over) return;
    const rect = ref.current.getBoundingClientRect();
    const tx = (e.clientX - rect.left) * (W / rect.width), ty = (e.clientY - rect.top) * (H / rect.height);
    let dx = tx - W / 2, dy = ty - (H - 34);
    if (dy > -30) dy = -30;
    const len = Math.hypot(dx, dy); dx = dx / len * 11; dy = dy / len * 11;
    s.shot = { x: W / 2, y: H - 34, dx, dy, color: s.cur };
    const step = () => {
      const sh = s.shot; if (!sh) return;
      sh.x += sh.dx; sh.y += sh.dy;
      if (sh.x < R || sh.x > W - R) sh.dx *= -1;
      let hit = sh.y <= R;
      outer: for (let r = 0; r < s.grid.length; r++) for (let c = 0; c < s.grid[r].length; c++) {
        if (s.grid[r][c] == null) continue;
        const [px, py] = pos(r, c);
        if (Math.hypot(px - sh.x, py - sh.y) < R * 1.82) { hit = true; break outer; }
      }
      if (hit) {
        let bestCell = null, bd = 1e9;
        for (let r = 0; r < s.grid.length + 1; r++) for (let c = 0; c < COLS - (r % 2); c++) {
          if (s.grid[r]?.[c] != null) continue;
          const [px, py] = pos(r, c), d = Math.hypot(px - sh.x, py - sh.y);
          if (d < bd) { bd = d; bestCell = [r, c]; }
        }
        settle(bestCell[0], bestCell[1]); return;
      }
      draw(); requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const aimMove = (e) => {
    const rect = ref.current.getBoundingClientRect();
    st.current.aim = [(e.clientX - rect.left) * (W / rect.width), (e.clientY - rect.top) * (H / rect.height)];
    if (!st.current.shot) draw();
  };
  return (
    <div className="card" style={{ textAlign: 'center' }}>
      <p className="mut" style={{ marginTop: 0 }}>Tap arah buat nembak, samakan 3 warna!</p>
      <canvas ref={ref} width={W} height={H} onClick={shoot} onMouseMove={aimMove}
        style={{ width: 'min(100%,360px)', borderRadius: 14, touchAction: 'manipulation' }} />
      <p className="mut">Skor {score} · Terbaik {best}</p>
      {over && <p><b>Game over! Skor {score}</b></p>}
      <div><button className="btn2" onClick={() => { reset(); draw(); }}>Main Lagi</button></div>
    </div>
  );
}

const TAB_PATH = { room: '/chatroom', pm: '/pm', friends: '/teman', feed: '/feed', gift: '/gift', shop: '/toko', game: '/game', profile: '/profil', admin: '/admin' };
const PATH_TAB = Object.fromEntries(Object.entries(TAB_PATH).map(([t, p]) => [p, t]));
PATH_TAB['/'] = 'room'; PATH_TAB['/room'] = 'room'; PATH_TAB['/shop'] = 'shop'; PATH_TAB['/profile'] = 'profile'; PATH_TAB['/friends'] = 'friends';
function tabFromPath() { return PATH_TAB[window.location.pathname.replace(/\/$/, '') || '/'] || 'room'; }
function roomSlug(name) { return String(name || '').trim().replace(/\s+/g, '-'); }
function pushPath(path) { if (window.location.pathname !== path) window.history.pushState({}, '', path); }

export default function App() {
  const [me, setMe] = useState(null);
  const [tab, setTab] = useState(tabFromPath);
  const [drawer, setDrawer] = useState('');
  const [gamePage, setGamePage] = useState('');
  const [bannerState, setBannerState] = useState(null);
  const [toastState, setToastState] = useState(null);
  const [online, setOnline] = useState([]);
  const [notifPerm, setNotifPerm] = useState(
    'Notification' in window ? Notification.permission : 'unsupported');

  // Room
  const [rooms, setRooms] = useState([]);
  const [currentRoom, setCurrentRoom] = useState(null);
  const [chatMsgs, setChatMsgs] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomTopic, setNewRoomTopic] = useState('');

  // PM
  const [pmUser, setPmUser] = useState(null);
  const [pmMsgs, setPmMsgs] = useState([]);
  const [pmInput, setPmInput] = useState('');
  const [pmTo, setPmTo] = useState('');
  const [convs, setConvs] = useState([]);
  const [unreadPm, setUnreadPm] = useState(() => new Set());

  // Gift / shop / game / profile
  const [gifts, setGifts] = useState([]);
  const [selectedGift, setSelectedGift] = useState(null);
  const [giftTo, setGiftTo] = useState('');
  const [giftMsg, setGiftMsg] = useState('');
  const [shop, setShop] = useState(null);
  const [pkgId, setPkgId] = useState('');
  const [pendingReq, setPendingReq] = useState(null);
  const [voucher, setVoucher] = useState('');
  const [poker, setPoker] = useState(null);
  const [pokerHeld, setPokerHeld] = useState([false, false, false, false, false]);
  const [pokerBet, setPokerBet] = useState(50);
  const [bj, setBj] = useState(null);
  const [bjBet, setBjBet] = useState(50);
  const [friendsData, setFriendsData] = useState({ friends: [], incoming: [], outgoing: [] });
  const [friendTo, setFriendTo] = useState('');
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [adminReqs, setAdminReqs] = useState([]);
  const [adminVouchers, setAdminVouchers] = useState([]);
  const [newVouchers, setNewVouchers] = useState([]);
  const [coinTo, setCoinTo] = useState('');
  const [coinAmt, setCoinAmt] = useState(1000);
  const [roleTo, setRoleTo] = useState('');
  const [roleVal, setRoleVal] = useState('moderator');
  const [vouCoins, setVouCoins] = useState(1000);
  const [vouCount, setVouCount] = useState(1);
  const [feedPosts, setFeedPosts] = useState([]);
  const [feedInput, setFeedInput] = useState('');
  const [lbBy, setLbBy] = useState('xp');
  const [leaderboard, setLeaderboard] = useState([]);
  const [profile, setProfile] = useState(null);
  const [received, setReceived] = useState([]);
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');

  const wsRef = useRef(null);
  const stateRef = useRef({});
  stateRef.current = { tab, pmUser, currentRoom };
  const chatLogRef = useRef(null);
  const pmLogRef = useRef(null);

  const banner = useCallback((text, ok = false) => setBannerState(text ? { text, ok } : null), []);
  const toast = useCallback((text, onClick) => {
    setToastState({ text, onClick, key: Date.now() });
    setTimeout(() => setToastState((t) => (t && t.text === text ? null : t)), onClick ? 8000 : 3500);
  }, []);

  useEffect(() => { chatLogRef.current?.scrollTo(0, chatLogRef.current.scrollHeight); }, [chatMsgs]);
  useEffect(() => { pmLogRef.current?.scrollTo(0, pmLogRef.current.scrollHeight); }, [pmMsgs]);

  const loadRooms = useCallback(async () => {
    try { setRooms((await api('/api/rooms')).rooms || []); } catch (e) { banner(e.message); }
  }, [banner]);

  const loadConversations = useCallback(async () => {
    if (!getToken()) return;
    try { setConvs((await api('/api/pm/conversations')).conversations || []); }
    catch { /* server lama: daftar online tetap jalan */ }
  }, []);

  const loadFriends = useCallback(async () => {
    if (!getToken()) return;
    setFriendsLoading(true);
    try {
      const d = await api('/api/friends');
      setFriendsData({ friends: d.friends || [], incoming: d.incoming || [], outgoing: d.outgoing || [] });
    } catch (e) { banner(e.message); }
    setFriendsLoading(false);
  }, [banner]);

  const friendAction = useCallback(async (fn, okText) => {
    if (friendBusy) return;
    setFriendBusy(true);
    try {
      const d = await fn();
      if (okText) banner(typeof okText === 'function' ? okText(d) : okText, true);
      await loadFriends();
      setFriendBusy(false);
      return true;
    } catch (e) { banner(e.message); }
    setFriendBusy(false);
    return false;
  }, [banner, friendBusy, loadFriends]);

  const requestFriend = useCallback((username) => friendAction(
    () => api('/api/friends/request', { method: 'POST', body: { username } }),
    (d) => (d.request?.status === 'accepted'
      ? `Kamu dan ${username} sekarang berteman.`
      : `Permintaan pertemanan terkirim ke ${username}.`),
  ), [friendAction]);

  const openPm = useCallback(async (username) => {
    setPmUser(username);
    setPmTo(username);
    setTab('pm');
    pushPath('/@' + encodeURIComponent(username));
    setUnreadPm((s) => { const n = new Set(s); n.delete(username); return n; });
    try {
      const d = await api('/api/pm/' + encodeURIComponent(username) + '/messages');
      setPmMsgs(d.messages || []);
      loadConversations();
    } catch (e) { banner(e.message); }
  }, [banner, loadConversations]);

  const appendPm = useCallback((m) => {
    setPmMsgs((list) => (m.id && list.some((x) => x.id === m.id) ? list : [...list, m]));
  }, []);

  // ---------- WebSocket ----------
  const connectWs = useCallback(() => {
    const ws = new WebSocket(WS);
    wsRef.current = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: getToken() }));
    ws.onclose = () => { if (getToken()) setTimeout(connectWs, 3000); };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      const st = stateRef.current;
      if (m.type === 'welcome') { setMe(m.user); setOnline(m.online || []); }
      else if (m.type === 'presence') setOnline(m.online || []);
      else if (m.type === 'room_joined') { setCurrentRoom(m.room); setChatMsgs(m.messages || []); setTab('room'); pushPath('/room/' + encodeURIComponent(roomSlug(m.room.name))); }
      else if (m.type === 'room_message') {
        if (st.currentRoom && m.message.roomId === st.currentRoom.id)
          setChatMsgs((list) => [...list, m.message]);
      } else if (m.type === 'pm') {
        const from = m.message.fromUsername || m.message.from;
        if (st.pmUser === from && st.tab === 'pm') appendPm(m.message);
        else {
          setUnreadPm((s) => new Set(s).add(from));
          toast(`✉️ PM dari ${from} — tap untuk membuka`, () => openPm(from));
          notify('Miggy — PM baru', `PM dari ${from}: ${m.message.body || '[gambar]'}`);
        }
        loadConversations();
      } else if (m.type === 'pm_sent') {
        if (m.message.to && st.pmUser === m.message.to) appendPm(m.message);
        loadConversations();
      } else if (m.type === 'gift_received') {
        const from = m.send?.from?.username || 'seseorang';
        toast('🎁 Gift masuk dari ' + from);
        notify('Miggy — Gift masuk', 'Gift masuk dari ' + from);
      } else if (m.type === 'coin_purchase_request') {
        const from = m.request?.username || 'user';
        toast('🪙 Permintaan beli koin dari ' + from);
        notify('Miggy — Permintaan beli koin', 'Permintaan beli koin dari ' + from);
      } else if (m.type === 'coin_purchase_request_status') {
        toast('Permintaan beli: ' + m.request.status);
        notify('Miggy — Permintaan beli', 'Status permintaan beli: ' + m.request.status);
      } else if (m.type === 'friend_request') {
        const from = m.request?.from?.username || 'seseorang';
        toast(`👥 Permintaan pertemanan dari ${from} — tap untuk membuka`, () => { setTab('friends'); loadFriends(); });
        notify('Miggy — Permintaan pertemanan', `Permintaan pertemanan dari ${from}`);
        loadFriends();
      } else if (m.type === 'friend_accepted') {
        const who = m.friend?.username || 'seseorang';
        toast(`👥 Kamu dan ${who} sekarang berteman.`, () => { setTab('friends'); loadFriends(); });
        notify('Miggy — Teman baru', `Kamu dan ${who} sekarang berteman.`);
        loadFriends();
      } else if (m.type === 'command_result' || m.type === 'gift_result') toast(m.text);
      else if (m.type === 'xp_update' || m.type === 'coins_changed') setMe(m.user);
      else if (m.type === 'error') banner(m.message);
    };
  }, [appendPm, banner, loadConversations, loadFriends, openPm, toast]);

  const wsSend = (o) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
  };

  const enterApp = useCallback((user) => {
    setMe(user);
    connectWs();
    loadRooms();
    loadConversations();
    loadFriends();
  }, [connectWs, loadConversations, loadFriends, loadRooms]);

  useEffect(() => {
    if (getToken()) {
      api('/api/me').then((d) => enterApp(d.user)).catch(() => setToken(''));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Loader per tab ----------
  const loadGifts = useCallback(async () => {
    try { setGifts((await api('/api/gifts?limit=50')).gifts || []); } catch (e) { banner(e.message); }
  }, [banner]);
  const loadShop = useCallback(async () => {
    try {
      const d = await api('/api/shop');
      setShop(d);
      if (d.packages?.length) setPkgId((cur) => cur || d.packages[0].id);
      const r = await api('/api/shop/purchase-requests').catch(() => ({ requests: [] }));
      setPendingReq((r.requests || []).find((x) => x.status === 'pending') || null);
    } catch (e) { banner(e.message); }
  }, [banner]);
  const loadAdmin = useCallback(async () => {
    try {
      const r = await api('/api/admin/purchase-requests?status=pending');
      setAdminReqs(r.requests || []);
      const v = await api('/api/admin/vouchers?status=unused&limit=50');
      setAdminVouchers(v.vouchers || []);
    } catch (e) { banner(e.message); }
  }, [banner]);
  const loadFeed = useCallback(async () => {
    try { setFeedPosts((await api('/api/feed?limit=50')).posts || []); } catch (e) { banner(e.message); }
  }, [banner]);
  const loadLeaderboard = useCallback(async (by) => {
    try {
      const d = await api('/api/leaderboard?by=' + by + '&limit=20');
      setLeaderboard(d.entries || []);
    } catch (e) { banner(e.message); }
  }, [banner]);
  const loadGame = useCallback(async () => {
    loadLeaderboard(lbBy);
    try {
      const d = await api('/api/game/state');
      setMe(d.user);
      if (d.poker.activeGame) { setPoker(d.poker.activeGame); setPokerHeld(d.poker.activeGame.held || pokerHeld); }
      if (d.blackjack.activeGame) setBj(d.blackjack.activeGame);
    } catch (e) { banner(e.message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [banner, lbBy, loadLeaderboard]);
  const loadProfile = useCallback(async () => {
    try {
      const d = await api('/api/me');
      setMe(d.user);
      setProfile({ ...d.user });
      const g = await api('/api/gifts/received?limit=20').catch(() => ({ gifts: [] }));
      setReceived(g.gifts || []);
    } catch (e) { banner(e.message); }
  }, [banner]);

  const gotoTab = (t) => {
    setTab(t);
    if (TAB_PATH[t]) pushPath(TAB_PATH[t]);
    if (t === 'room') loadRooms();
    if (t === 'pm') loadConversations();
    if (t === 'friends') loadFriends();
    if (t === 'feed') loadFeed();
    if (t === 'admin') loadAdmin();
    if (t === 'gift') loadGifts();
    if (t === 'shop') loadShop();
    if (t === 'game') loadGame();
    if (t === 'profile') loadProfile();
  };

  useEffect(() => {
    if (!me) return;
    const apply = () => {
      const m = window.location.pathname.match(/^\/@(.+)$/);
      if (m) { openPm(decodeURIComponent(m[1])); return; }
      const gm = window.location.pathname.match(/^\/game\/(tic-tac-toe|ular|bubble)$/);
      if (gm) { setTab('game'); setGamePage(gm[1]); loadGame(); return; }
      setGamePage('');
      const rm = window.location.pathname.match(/^\/room\/(.+)$/);
      if (rm) {
        setTab('room');
        const slug = decodeURIComponent(rm[1]).toLowerCase();
        api('/api/rooms').then((d) => {
          const list = d.rooms || []; setRooms(list);
          const r = list.find((x) => roomSlug(x.name).toLowerCase() === slug);
          if (!r) { banner('Room tidak ditemukan: ' + decodeURIComponent(rm[1])); return; }
          let password;
          if (r.locked) password = prompt('Password room ' + r.name) || '';
          let tries = 0;
          const send = () => {
            if (stateRef.current.currentRoom?.id === r.id) return;
            if (wsRef.current && wsRef.current.readyState === 1)
              wsSend({ type: 'join_room', roomId: r.id, ...(password ? { password } : {}) });
            if (++tries < 8) setTimeout(send, 1000);
          };
          send();
        }).catch((e) => banner(e.message));
        return;
      }
      gotoTab(tabFromPath());
    };
    apply();
    window.addEventListener('popstate', apply);
    return () => window.removeEventListener('popstate', apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!me]);

  // ---------- Auth ----------
  const [username, setUsername] = useState(localStorage.getItem('miggy_saved_id') || '');
  const [password, setPassword] = useState('');
  const [loginErr, setLoginErr] = useState('');
  const auth = async (path) => {
    setLoginErr('');
    try {
      const d = await api(path, { method: 'POST', body: { username: username.trim(), password } });
      setToken(d.token);
      localStorage.setItem('miggy_saved_id', d.user.username);
      enterApp(d.user);
    } catch (e) { setLoginErr(e.message); }
  };
  const logout = () => {
    setToken('');
    setMe(null);
    setUnreadPm(new Set());
    setFriendsData({ friends: [], incoming: [], outgoing: [] });
    setFriendTo('');
    wsRef.current?.close();
    setUsername(localStorage.getItem('miggy_saved_id') || '');
  };

  const askNotif = async () => {
    if (!('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === 'granted') toast('🔔 Notifikasi aktif.');
    else if (perm === 'denied') banner('Notifikasi diblokir browser. Aktifkan lewat pengaturan situs di browser.');
  };

  // ---------- Kirim gambar (20 koin) ----------
  const sendImage = async ({ blob, width, height }, target) => {
    try {
      const qs = target.roomId ? `?roomId=${target.roomId}` : `?to=${encodeURIComponent(target.to)}`;
      const d = await apiBinary('/api/images' + qs, blob, {
        'X-Image-Width': String(width), 'X-Image-Height': String(height),
      });
      setMe(d.user);
      // Room: pesan datang via WS broadcast. PM: pm_sent ke semua socket.
      toast(`🖼️ Gambar terkirim (${IMAGE_COST} koin).`);
    } catch (e) { banner(e.message); }
  };

  if (!me) {
    return (
      <section id="login">
        <img className="logo" src="/assets/logo.png" alt="Logo Miggy" />
        <h1>Miggy</h1>
        <p className="mut" style={{ textAlign: 'center' }}>
          Chat room, PM, gift &amp; game koin.<br />Akun sama dengan aplikasi Android.
        </p>
        {loginErr && <div className="err">{loginErr}</div>}
        <label>ID / Username</label>
        <input value={username} onChange={(e) => setUsername(e.target.value)}
          autoComplete="username" placeholder="3-20 karakter" />
        <label>Password</label>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password" placeholder="Minimal 6 karakter"
          onKeyDown={(e) => e.key === 'Enter' && auth('/api/login')} />
        {localStorage.getItem('miggy_saved_id') && (
          <p className="mut">ID terakhir tersimpan di browser ini. Password tidak disimpan.</p>
        )}
        <div className="row">
          <button className="btn" onClick={() => auth('/api/login')}>Masuk</button>
          <button className="btn2" onClick={() => auth('/api/register')}>Daftar</button>
        </div>
        <p className="mut" style={{ textAlign: 'center', marginTop: 16 }}>
          Belum punya aplikasi?{' '}
          <a href="https://github.com/suromadu/miggy/releases" target="_blank" rel="noopener">
            Download Miggy Android
          </a>
        </p>
      </section>
    );
  }

  const chip = (u) => (
    <span key={u.username} className="chip" onClick={() => openPm(u.username)}>
      {u.username} <LevelBadge level={u.level} />
    </span>
  );

  return (
    <section>
      <header>
        <button className="ghost hamb" onClick={() => setDrawer('left')} aria-label="Menu">☰</button>
        <img src="/assets/logo.png" alt="" />
        <b>Miggy</b>
        <div className="me">
          {me.username} <LevelBadge level={me.level} size={26} /><br />🪙 {fmt(me.coins)} koin
        </div>
        <img className="headava" alt="Profil" title="Profil & pengaturan"
          src={me.avatarUrl ? API + me.avatarUrl : '/assets/logo.png'}
          style={me.frame ? { border: `3px solid ${me.frame.color}` } : undefined}
          onClick={() => setDrawer('right')} />
      </header>
      {drawer && <div className="scrim" onClick={() => setDrawer('')} />}
      <div className="layout">
      <aside className={'side left' + (drawer === 'left' ? ' open' : '')}>
        {[['room', '💬 ROOM'], ['pm', '✉️ PM'], ['friends', '👥 TEMAN'], ['feed', '📰 FEED'], ['gift', '🎁 GIFT'], ['shop', '🪙 TOKO KOIN'], ['game', '🎮 GAME'], ...(me.role === 'admin' ? [['admin', '🛡️ ADMIN']] : [])]
          .map(([t, label]) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => { gotoTab(t); setDrawer(''); }}>
              {label}
              {t === 'pm' && unreadPm.size > 0 && <span className="badge">{unreadPm.size}</span>}
              {t === 'friends' && friendsData.incoming.length > 0 && <span className="badge">{friendsData.incoming.length}</span>}
            </button>
          ))}
      </aside>
      <main>
        {bannerState && <div className={bannerState.ok ? 'ok' : 'err'}>{bannerState.text}</div>}

        {tab === 'room' && !currentRoom && (
          <div>
            <div className="band">👥 Online ({online.length}) — tap nama untuk PM</div>
            <div className="chips">
              {online.length ? online.map(chip) : <span className="mut">Belum ada yang online.</span>}
            </div>
            <div className="band">💬 Daftar Room</div>
            {rooms.length ? rooms.map((r) => (
              <div key={r.id} className="room" onClick={() => {
                let password;
                if (r.locked) password = prompt('Password room ' + r.name) || '';
                wsSend({ type: 'join_room', roomId: r.id, ...(password ? { password } : {}) });
              }}>
                <b>{r.category === 'official' ? '⭐ ' : ''}{r.name}{r.locked ? ' 🔒' : ''}
                  <br /><span className="mut">{r.topic || ''}</span></b>
                <span className="cap">({r.onlineMembers}/{r.capacity})</span>
              </div>
            )) : <p className="mut">Belum ada room.</p>}
            <div className="card">
              <b>Buat room</b>
              <label>Nama room</label>
              <input value={newRoomName} onChange={(e) => setNewRoomName(e.target.value)} placeholder="3-30 karakter" />
              <label>Topik</label>
              <input value={newRoomTopic} onChange={(e) => setNewRoomTopic(e.target.value)} placeholder="Topik room" />
              <p><button className="btn2" onClick={async () => {
                try {
                  await api('/api/rooms', { method: 'POST', body: { name: newRoomName.trim(), topic: newRoomTopic.trim(), capacity: 60 } });
                  setNewRoomName(''); setNewRoomTopic(''); loadRooms(); toast('Room dibuat.');
                } catch (e) { banner(e.message); }
              }}>Buat Room</button></p>
            </div>
          </div>
        )}

        {tab === 'room' && currentRoom && (
          <div>
            <div className="row" style={{ alignItems: 'center' }}>
              <button className="ghost" style={{ flex: '0 0 auto' }} onClick={() => {
                wsSend({ type: 'leave_room', roomId: currentRoom.id });
                setCurrentRoom(null); loadRooms(); pushPath('/chatroom');
              }}>← Room</button>
              <b style={{ flex: 1 }}>{currentRoom.name}</b>
            </div>
            <p className="mut">{currentRoom.topic || ''}</p>
            <div className="chatlog" ref={chatLogRef}>
              {chatMsgs.map((m, i) => <Msg key={m.id || i} m={m} />)}
            </div>
            <div className="sendrow">
              <ImageButtons onImage={(img) => sendImage(img, { roomId: currentRoom.id })} />
              <input value={chatInput} onChange={(e) => setChatInput(e.target.value)}
                placeholder="Tulis pesan… (/me, /roll, /gift)"
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  const body = chatInput.trim(); if (!body) return;
                  wsSend({ type: 'room_message', roomId: currentRoom.id, body });
                  setChatInput('');
                }} />
              <button className="btn" onClick={() => {
                const body = chatInput.trim(); if (!body) return;
                wsSend({ type: 'room_message', roomId: currentRoom.id, body });
                setChatInput('');
              }}>Kirim</button>
            </div>
            <p className="mut">Kirim gambar dari kamera/file: {IMAGE_COST} koin per gambar.</p>
          </div>
        )}

        {tab === 'pm' && (
          <div>
            <div className="band">✉️ Pesan Pribadi</div>
            <div className="sendrow" style={{ margin: '0 0 10px' }}>
              <input value={pmTo} onChange={(e) => setPmTo(e.target.value)} placeholder="ID tujuan" />
              <button className="btn2" onClick={() => pmTo.trim() && openPm(pmTo.trim())}>Buka PM</button>
            </div>
            <div className="band">🕘 Percakapan terakhir</div>
            {convs.length ? convs.map((c) => (
              <div key={c.username} className="conv" onClick={() => openPm(c.username)}>
                <b>
                  {c.online && <span className="dot">● </span>}{c.username}
                  {unreadPm.has(c.username) && <span className="badge">baru</span>}
                  <br /><span className="last">{c.lastFromMe ? 'Kamu: ' : ''}{String(c.lastBody || '').slice(0, 60)}</span>
                </b>
                <span className="mut">
                  {c.lastAt ? new Date(c.lastAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : ''}
                </span>
              </div>
            )) : <p className="mut">Belum ada percakapan.</p>}
            <div className="band">👥 Online</div>
            <div className="chips">{online.filter((u) => u.username !== me.username).map(chip)}</div>
            {pmUser && (
              <div>
                <div className="row" style={{ alignItems: 'center' }}>
                  <b style={{ flex: 1 }}>PM dengan {pmUser}</b>
                  {(() => {
                    if (pmUser === me.username) return null;
                    const inc = friendsData.incoming.find((r) => r.from.username === pmUser);
                    if (friendsData.friends.some((f) => f.username === pmUser))
                      return <button className="ghost" disabled>Teman ✓</button>;
                    if (inc) return (
                      <button className="btn2" disabled={friendBusy} onClick={() => friendAction(
                        () => api(`/api/friends/${inc.id}/accept`, { method: 'POST', body: {} }),
                        `Kamu dan ${pmUser} sekarang berteman.`)}>Terima Permintaan</button>);
                    if (friendsData.outgoing.some((r) => r.to.username === pmUser))
                      return <button className="ghost" disabled>Menunggu</button>;
                    return (
                      <button className="btn2" disabled={friendBusy}
                        onClick={() => requestFriend(pmUser)}>Tambah Teman</button>);
                  })()}
                </div>
                <div className="chatlog" ref={pmLogRef}>
                  {pmMsgs.map((m, i) => <Msg key={m.id || i} m={m} />)}
                </div>
                <div className="sendrow">
                  <ImageButtons onImage={(img) => sendImage(img, { to: pmUser })} />
                  <input value={pmInput} onChange={(e) => setPmInput(e.target.value)}
                    placeholder="Tulis PM…"
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      const body = pmInput.trim(); if (!body) return;
                      wsSend({ type: 'pm', to: pmUser, body }); setPmInput('');
                    }} />
                  <button className="btn" onClick={() => {
                    const body = pmInput.trim(); if (!body) return;
                    wsSend({ type: 'pm', to: pmUser, body }); setPmInput('');
                  }}>Kirim</button>
                </div>
                <p className="mut">Kirim gambar dari kamera/file: {IMAGE_COST} koin per gambar.</p>
              </div>
            )}
          </div>
        )}

        {tab === 'friends' && (
          <div>
            <div className="band">👥 Permintaan Masuk ({friendsData.incoming.length})</div>
            {friendsData.incoming.length ? friendsData.incoming.map((r) => (
              <div key={r.id} className="conv">
                <b style={{ flex: 1 }}>
                  {r.from.displayName || r.from.username}
                  {' '}<LevelBadge level={r.from.level} />
                  <br /><span className="last">@{r.from.username}</span>
                </b>
                <span className="row" style={{ flex: '0 0 auto' }}>
                  <button className="btn2" disabled={friendBusy} onClick={() => friendAction(
                    () => api(`/api/friends/${r.id}/accept`, { method: 'POST', body: {} }),
                    `Kamu dan ${r.from.username} sekarang berteman.`)}>Terima</button>
                  <button className="ghost" disabled={friendBusy} onClick={() => friendAction(
                    () => api(`/api/friends/${r.id}/reject`, { method: 'POST', body: {} }),
                    `Permintaan dari ${r.from.username} ditolak.`)}>Tolak</button>
                </span>
              </div>
            )) : <p className="mut">Tidak ada permintaan masuk.</p>}
            <div className="band">➕ Tambah Teman</div>
            <div className="sendrow" style={{ margin: '0 0 10px' }}>
              <input value={friendTo} onChange={(e) => setFriendTo(e.target.value)} placeholder="ID / username persis" />
              <button className="btn2" disabled={friendBusy} onClick={() => {
                const to = friendTo.trim();
                if (!to) return banner('Isi ID tujuan dulu.');
                if (to === me.username) return banner('Tidak bisa meminta pertemanan ke diri sendiri.');
                requestFriend(to).then((ok) => { if (ok) setFriendTo(''); });
              }}>Tambah</button>
            </div>
            <div className="band">👥 Teman ({friendsData.friends.length}) — tap nama untuk PM</div>
            {friendsLoading && !friendsData.friends.length
              ? <p className="mut">Memuat daftar teman…</p>
              : friendsData.friends.length
                ? [...friendsData.friends]
                  .sort((a, b) => Number(b.online) - Number(a.online))
                  .map((f) => (
                    <div key={f.username} className="conv">
                      <b style={{ flex: 1, cursor: 'pointer' }} onClick={() => openPm(f.username)}>
                        {f.online ? <span className="dot">●</span> : null} {f.displayName || f.username}
                        {' '}<LevelBadge level={f.level} />
                        <br /><span className="last">@{f.username}{f.status ? ' · ' + f.status : ''}</span>
                      </b>
                      <button className="ghost" disabled={friendBusy} onClick={() => {
                        if (!confirm(`Hapus ${f.username} dari daftar teman?`)) return;
                        friendAction(
                          () => api('/api/friends/' + encodeURIComponent(f.username), { method: 'DELETE', body: {} }),
                          `${f.username} dihapus dari daftar teman.`);
                      }}>Hapus</button>
                    </div>
                  ))
                : <p className="mut">Belum ada teman.</p>}
            <div className="band">🕘 Permintaan Terkirim ({friendsData.outgoing.length})</div>
            {friendsData.outgoing.length ? friendsData.outgoing.map((r) => (
              <div key={r.id} className="conv">
                <b style={{ flex: 1 }}>
                  {r.to.displayName || r.to.username}
                  {' '}<LevelBadge level={r.to.level} />
                  <br /><span className="last">@{r.to.username}</span>
                </b>
                <span className="mut">menunggu</span>
              </div>
            )) : <p className="mut">Tidak ada permintaan terkirim.</p>}
          </div>
        )}

        {tab === 'feed' && (
          <div>
            <div className="band">📰 Feed</div>
            <div className="card">
              <textarea value={feedInput} maxLength={280} rows={3}
                onChange={(e) => setFeedInput(e.target.value)}
                placeholder="Tulis sesuatu untuk semua orang… (maks 280 karakter)" />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="mut">{feedInput.length}/280</span>
                <button className="btn" disabled={!feedInput.trim()} onClick={async () => {
                  try {
                    const d = await api('/api/feed', { method: 'POST', body: { body: feedInput.trim() } });
                    setFeedPosts((cur) => [d.post, ...cur]);
                    setFeedInput('');
                    toast('Posting terkirim');
                  } catch (e) { banner(e.message); }
                }}>Posting</button>
              </div>
            </div>
            {feedPosts.length === 0 && <p className="mut">Belum ada posting. Jadi yang pertama!</p>}
            {feedPosts.map((p) => (
              <div key={p.id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <b style={p.author?.nameColor ? { color: p.author.nameColor.color } : undefined}>
                    {p.author?.badge ? p.author.badge.emoji + ' ' : ''}{p.author?.username || '?'}
                    {p.author?.online ? ' 🟢' : ''}
                  </b>
                  <span className="mut">{new Date(p.createdAt).toLocaleString('id-ID')}</span>
                </div>
                {p.author?.title && <div className="mut">{p.author.title}</div>}
                <p style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{p.body}</p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className={p.likedByMe ? 'btn' : 'ghost'} onClick={async () => {
                    try {
                      const d = await api(`/api/feed/${p.id}/like`, { method: p.likedByMe ? 'DELETE' : 'POST', body: {} });
                      setFeedPosts((cur) => cur.map((x) => (x.id === p.id ? d.post : x)));
                    } catch (e) { banner(e.message); }
                  }}>{p.likedByMe ? '❤️' : '🤍'} {p.likeCount}</button>
                  {p.author?.username === me.username && (
                    <button className="ghost" onClick={async () => {
                      if (!window.confirm('Hapus posting ini?')) return;
                      try {
                        await api(`/api/feed/${p.id}`, { method: 'DELETE', body: {} });
                        setFeedPosts((cur) => cur.filter((x) => x.id !== p.id));
                        toast('Posting dihapus');
                      } catch (e) { banner(e.message); }
                    }}>🗑️ Hapus</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'gift' && (
          <div>
            <div className="band">🎁 Kirim Gift</div>
            <label>Kirim ke ID</label>
            <input value={giftTo} onChange={(e) => setGiftTo(e.target.value)} placeholder="ID penerima" />
            <label>Pesan (opsional)</label>
            <input value={giftMsg} onChange={(e) => setGiftMsg(e.target.value)} placeholder="Pesan untuk penerima" />
            <p className="mut">
              {selectedGift ? `Terpilih: ${selectedGift.name} — ${selectedGift.price} koin` : 'Pilih gift di bawah.'}
            </p>
            <p><button className="btn" onClick={async () => {
              if (!selectedGift) return banner('Pilih gift dulu.');
              const to = giftTo.trim(); if (!to) return banner('Isi ID penerima dulu.');
              try {
                const d = await api('/api/gifts/send', {
                  method: 'POST',
                  body: { giftId: selectedGift.id, to, message: giftMsg.trim() || undefined },
                });
                setMe(d.user);
                banner(`Gift ${selectedGift.name} terkirim ke ${to}.`, true);
              } catch (e) { banner(e.message); }
            }}>Kirim Gift</button></p>
            <div className="grid">
              {gifts.map((g) => (
                <div key={g.id} className={`gift ${selectedGift?.id === g.id ? 'sel' : ''}`}
                  onClick={() => setSelectedGift(g)}>
                  {g.icon
                    ? <img src={giftIcon(g.icon)} alt="" />
                    : <div style={{ fontSize: 40 }}>{g.emoji || '🎁'}</div>}
                  <div><b>{g.name}</b></div>
                  <div className="mut">🪙 {g.price}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'shop' && shop && (
          <div>
            <div className="card">
              <div className="mut">Saldo saya</div>
              <h2 style={{ margin: '4px 0' }}>{fmt(shop.balance)} koin</h2>
              <button className="ghost" disabled={shop.dailyBonus.claimedToday} onClick={async () => {
                try {
                  const d = await api('/api/shop/daily', { method: 'POST', body: {} });
                  setMe(d.user); loadShop(); toast('+' + d.amount + ' koin');
                } catch (e) { banner(e.message); }
              }}>
                {shop.dailyBonus.claimedToday
                  ? 'Bonus hari ini sudah diklaim'
                  : `🎁 Klaim bonus harian +${shop.dailyBonus.amount}`}
              </button>
            </div>
            <div className="band">🪙 Paket Koin</div>
            <div className="card">
              <label>Pilih paket</label>
              <select value={pkgId} onChange={(e) => setPkgId(e.target.value)}>
                {shop.packages.map((p) => (
                  <option key={p.id} value={p.id}>🪙 {fmt(p.coins)} koin · {p.priceLabel}</option>
                ))}
              </select>
              <p><button className="btn" onClick={async () => {
                try {
                  await api('/api/shop/purchase-requests', { method: 'POST', body: { packageId: pkgId } });
                  banner('Permintaan terkirim. Admin akan menghubungimu untuk pembayaran dan kode voucher.', true);
                  loadShop();
                } catch (e) { banner(e.message); }
              }}>Minta Beli via Admin</button></p>
              <p className="mut">Pilih paket, kirim permintaan, lalu admin menghubungimu untuk pembayaran dan kode voucher.</p>
              {pendingReq && (
                <div className="ok">
                  Permintaan beli {fmt(pendingReq.coins)} koin ({pendingReq.priceLabel}) menunggu admin.
                </div>
              )}
            </div>
            <div className="band">✨ Kosmetik</div>
            {me && (
              <div className="card" style={{ textAlign: 'center' }}>
                <div className="mut">Pratinjau namamu</div>
                <img className="avatar" alt="Foto profil" style={{ margin: '10px auto 0', ...(me.frame ? { border: `4px solid ${me.frame.color}`, boxShadow: `0 0 0 3px ${me.frame.color}55, 0 0 14px ${me.frame.color}` } : {}) }}
                  src={me.avatarUrl ? API + me.avatarUrl : '/assets/logo.png'} />
                <div style={{ fontSize: 18, marginTop: 6 }}>
                  <span style={{
                    display: 'inline-block', padding: '4px 14px', borderRadius: 999,
                    border: me.frame ? `3px solid ${me.frame.color}` : '3px solid transparent',
                    color: me.nameColor ? me.nameColor.color : undefined, fontWeight: 800,
                  }}>
                    {me.badge ? me.badge.emoji + ' ' : ''}{me.username}
                  </span>
                </div>
                {me.title && <div className="mut">{me.title}</div>}
              </div>
            )}
            {[['frame', '🖼️ Bingkai Avatar'], ['title', '🏷️ Gelar'], ['namecolor', '🎨 Warna Nama'], ['badge', '⭐ Lencana']].map(([slot, label]) => (
              <div key={slot}>
                <div className="band">{label}</div>
                <div className="grid">
                  {(shop.items || []).filter((it) => it.slot === slot).map((it) => (
                    <div key={it.id} className="gift" style={it.equipped ? { outline: '2px solid var(--org)' } : undefined}>
                      <div style={{
                        fontSize: 34, width: 52, height: 52, margin: '0 auto', lineHeight: '52px',
                        borderRadius: '50%',
                        border: it.color ? `3px solid ${it.color}` : '3px solid transparent',
                        color: slot === 'namecolor' ? it.color : undefined,
                      }}>{it.emoji}</div>
                      <div><b style={slot === 'namecolor' ? { color: it.color } : undefined}>{it.name}</b></div>
                      <div className="mut">{it.description}</div>
                      <div className="mut">🪙 {fmt(it.price)}</div>
                      {!it.owned && (
                        <button className="btn" disabled={shop.balance < it.price} onClick={async () => {
                          if (!window.confirm(`Beli ${it.name} seharga ${it.price} koin?`)) return;
                          try {
                            const d = await api('/api/shop/buy', { method: 'POST', body: { itemId: it.id } });
                            setMe(d.user); loadShop();
                            banner(`${it.name} terbeli. Tap Pasang untuk memakainya.`, true);
                          } catch (e) { banner(e.message); }
                        }}>{shop.balance < it.price ? 'Koin kurang' : 'Beli'}</button>
                      )}
                      {it.owned && (
                        <button className={it.equipped ? 'ghost' : 'btn2'} onClick={async () => {
                          try {
                            const d = await api('/api/shop/equip', { method: 'POST', body: { itemId: it.id } });
                            setMe(d.user); loadShop();
                            toast(d.equipped ? `${it.name} terpasang` : `${it.name} dilepas`);
                          } catch (e) { banner(e.message); }
                        }}>{it.equipped ? 'Terpasang · Lepas' : 'Pasang'}</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div className="band">🎟️ Tukar Voucher</div>
            <div className="card">
              <label>Kode voucher</label>
              <div className="sendrow" style={{ margin: 0 }}>
                <input value={voucher} onChange={(e) => setVoucher(e.target.value)} placeholder="MIGGY-XXXX-XXXX" />
                <button className="btn2" onClick={async () => {
                  try {
                    const d = await api('/api/shop/redeem', { method: 'POST', body: { code: voucher.trim() } });
                    setMe(d.user); setVoucher('');
                    banner('Voucher berhasil ditukar jadi koin.', true); loadShop();
                  } catch (e) { banner(e.message); }
                }}>Tukar</button>
              </div>
            </div>
          </div>
        )}

        {tab === 'admin' && me.role === 'admin' && (
          <div>
            <div className="band">🛠️ Permintaan Beli Koin ({adminReqs.length} menunggu)</div>
            {adminReqs.length === 0 && <p className="mut">Tidak ada permintaan menunggu.</p>}
            {adminReqs.map((r) => (
              <div key={r.id} className="card">
                <b>{r.buyer?.username || '?'}</b> — 🪙 {fmt(r.coins)} koin · {r.priceLabel}
                <div className="mut">{new Date(r.createdAt).toLocaleString('id-ID')}</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button className="btn" onClick={async () => {
                    try {
                      await api('/api/admin/purchase-requests/status', { method: 'POST', body: { id: r.id, status: 'done' } });
                      loadAdmin(); toast('Permintaan selesai');
                    } catch (e) { banner(e.message); }
                  }}>Selesai</button>
                  <button className="ghost" onClick={async () => {
                    if (!window.confirm(`Tolak permintaan ${r.buyer?.username}?`)) return;
                    try {
                      await api('/api/admin/purchase-requests/status', { method: 'POST', body: { id: r.id, status: 'rejected' } });
                      loadAdmin(); toast('Permintaan ditolak');
                    } catch (e) { banner(e.message); }
                  }}>Tolak</button>
                </div>
              </div>
            ))}
            <div className="band">🪙 Beri Koin</div>
            <div className="card">
              <label>ID penerima</label>
              <input value={coinTo} onChange={(e) => setCoinTo(e.target.value)} placeholder="ID user" />
              <label>Jumlah koin</label>
              <input type="number" value={coinAmt} min="1" max="100000" onChange={(e) => setCoinAmt(e.target.value)} />
              <p><button className="btn" onClick={async () => {
                if (!coinTo.trim()) return banner('Isi ID penerima dulu.');
                if (!window.confirm(`Beri ${coinAmt} koin ke ${coinTo.trim()}?`)) return;
                try {
                  const d = await api('/api/admin/coins', { method: 'POST', body: { username: coinTo.trim(), amount: Number(coinAmt) } });
                  banner(`${coinAmt} koin terkirim ke ${d.user.username}. Saldo dia sekarang ${fmt(d.user.coins)}.`, true);
                } catch (e) { banner(e.message); }
              }}>Beri Koin</button></p>
            </div>
            <div className="band">🎟️ Buat Voucher</div>
            <div className="card">
              <label>Isi koin per voucher</label>
              <input type="number" value={vouCoins} min="10" max="100000" onChange={(e) => setVouCoins(e.target.value)} />
              <label>Jumlah voucher</label>
              <input type="number" value={vouCount} min="1" max="100" onChange={(e) => setVouCount(e.target.value)} />
              <p><button className="btn" onClick={async () => {
                try {
                  const d = await api('/api/admin/vouchers', { method: 'POST', body: { coins: Number(vouCoins), count: Number(vouCount) } });
                  setNewVouchers(d.vouchers || []);
                  loadAdmin();
                  banner('Voucher dibuat. Salin kodenya sekarang — kode hanya tampil sekali.', true);
                } catch (e) { banner(e.message); }
              }}>Buat Voucher</button></p>
              {newVouchers.map((v, i) => (
                <div key={i} className="ok">🪙 {fmt(v.coins)} — <b>{v.code}</b></div>
              ))}
            </div>
            <div className="band">🎟️ Voucher Belum Terpakai ({adminVouchers.length})</div>
            {adminVouchers.map((v) => (
              <div key={v.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>🪙 {fmt(v.coins)}{v.batchLabel ? ` · ${v.batchLabel}` : ''}</span>
                <button className="ghost" onClick={async () => {
                  if (!window.confirm('Cabut voucher ini?')) return;
                  try {
                    await api('/api/admin/vouchers/revoke', { method: 'POST', body: { id: v.id } });
                    loadAdmin(); toast('Voucher dicabut');
                  } catch (e) { banner(e.message); }
                }}>Cabut</button>
              </div>
            ))}
            <div className="band">👑 Jabatan</div>
            <div className="card">
              <label>ID user</label>
              <input value={roleTo} onChange={(e) => setRoleTo(e.target.value)} placeholder="ID user" />
              <label>Jabatan baru</label>
              <select value={roleVal} onChange={(e) => setRoleVal(e.target.value)}>
                <option value="member">member</option>
                <option value="moderator">moderator</option>
                <option value="admin">admin</option>
              </select>
              <p><button className="btn" onClick={async () => {
                if (!roleTo.trim()) return banner('Isi ID user dulu.');
                if (!window.confirm(`Ubah jabatan ${roleTo.trim()} jadi ${roleVal}?`)) return;
                try {
                  const d = await api('/api/admin/role', { method: 'POST', body: { username: roleTo.trim(), role: roleVal } });
                  banner(`Jabatan ${d.user.username} sekarang ${d.user.role}.`, true);
                } catch (e) { banner(e.message); }
              }}>Ubah Jabatan</button></p>
            </div>
          </div>
        )}

        {tab === 'game' && gamePage && (
          <div>
            <button className="ghost" onClick={() => { setGamePage(''); pushPath('/game'); }}>← Game</button>
            <div className="band">{gamePage === 'ular' ? '🐍 Ular-ularan' : gamePage === 'bubble' ? '🫧 Bubble Pop' : '❌⭕ Tic Tac Toe'}</div>
            {gamePage === 'ular' ? <SnakeGame /> : gamePage === 'bubble' ? <BubblePop /> : <TicTacToe />}
          </div>
        )}

        {tab === 'game' && !gamePage && (
          <div>
            <div className="band">🎲 Game Lainnya</div>
            <div className="grid">
              <div className="gift" onClick={() => { setGamePage('tic-tac-toe'); pushPath('/game/tic-tac-toe'); }}>
                <div style={{ fontSize: 40 }}>❌⭕</div><b>Tic Tac Toe</b><div className="mut">Lawan bot</div>
              </div>
              <div className="gift" onClick={() => { setGamePage('bubble'); pushPath('/game/bubble'); }}>
                <div style={{ fontSize: 40 }}>🫧</div><b>Bubble Pop</b><div className="mut">Tembak gelembung warna</div>
              </div>
              <div className="gift" onClick={() => { setGamePage('ular'); pushPath('/game/ular'); }}>
                <div style={{ fontSize: 40 }}>🐍</div><b>Ular-ularan</b><div className="mut">Makan apel, skor tertinggi</div>
              </div>
            </div>
            <div className="band">♠️ Poker — Jacks or Better</div>
            <div className="card">
              <div className="cardsrow">
                {!poker && [0,1,2,3,4].map((i) => <PlayCard key={i} code={null} />)}
                {poker?.cards?.map((c, i) => (
                  <PlayCard key={i} code={c} held={pokerHeld[i]}
                    onClick={poker.status === 'playing' ? () => {
                      const next = [...pokerHeld]; next[i] = !next[i]; setPokerHeld(next);
                    } : undefined} />
                ))}
              </div>
              <p className="mut">
                {!poker && 'Taruhan 10–500 koin. Deal 5 kartu, tap kartu untuk HOLD, lalu Draw.'}
                {poker?.status === 'playing' && `Taruhan ${poker.bet} koin. Tap kartu untuk HOLD, lalu Draw.`}
                {poker && poker.status !== 'playing' &&
                  (poker.payout > 0 ? `Menang ${poker.payout} koin! (${poker.result || ''})` : 'Belum menang. Coba lagi.')}
              </p>
              <div className="sendrow" style={{ margin: 0 }}>
                <input type="number" value={pokerBet} min="10" max="500"
                  onChange={(e) => setPokerBet(e.target.value)} />
                {poker?.status !== 'playing' && (
                  <button className="btn" onClick={async () => {
                    try {
                      const d = await api('/api/game/poker/deal', { method: 'POST', body: { bet: Number(pokerBet) } });
                      setMe(d.user); setPoker(d.game);
                      setPokerHeld(d.game.held || [false, false, false, false, false]);
                    } catch (e) { banner(e.message); }
                  }}>Deal</button>
                )}
                {poker?.status === 'playing' && (
                  <button className="btn2" onClick={async () => {
                    try {
                      const d = await api('/api/game/poker/draw', { method: 'POST', body: { held: pokerHeld } });
                      setMe(d.user); setPoker(d.game);
                    } catch (e) { banner(e.message); }
                  }}>Draw</button>
                )}
              </div>
              <p className="mut">Pair J+ 1x · Two Pair 2x · Three of a Kind 3x · Straight 4x · Flush 6x · Full House 9x · Four of a Kind 25x · Straight Flush 50x · Royal Flush 250x</p>
            </div>
            <div className="band">🃏 Blackjack</div>
            <div className="card">
              <p className="mut" style={{ margin: 0 }}>Dealer</p>
              <div className="cardsrow">{!bj && [0,1].map((i) => <PlayCard key={i} code={null} />)}{bj?.dealerCards?.map((c, i) => <PlayCard key={i} code={c} />)}</div>
              <p className="mut" style={{ margin: '6px 0 0' }}>Kamu</p>
              <div className="cardsrow">{!bj && [0,1].map((i) => <PlayCard key={i} code={null} />)}{bj?.playerCards?.map((c, i) => <PlayCard key={i} code={c} />)}</div>
              <p className="mut">
                {!bj && 'Taruhan 10–500 koin.'}
                {bj?.status === 'playing' && `Kartumu ${bj.playerValue}, dealer ${bj.dealerValue}. Taruhan ${bj.bet}.`}
                {bj && bj.status !== 'playing' &&
                  `Selesai: ${bj.result || ''}${bj.payout ? ` — menang ${bj.payout} koin` : ''}. Kartumu ${bj.playerValue}, dealer ${bj.dealerValue}.`}
              </p>
              <div className="sendrow" style={{ margin: 0 }}>
                <input type="number" value={bjBet} min="10" max="500"
                  onChange={(e) => setBjBet(e.target.value)} />
                <button className="btn" onClick={async () => {
                  try {
                    const d = await api('/api/game/blackjack/deal', { method: 'POST', body: { bet: Number(bjBet) } });
                    setMe(d.user); setBj(d.game);
                  } catch (e) { banner(e.message); }
                }}>Deal</button>
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                {[['Hit', '/api/game/blackjack/hit'], ['Stand', '/api/game/blackjack/stand'],
                  ['Double', '/api/game/blackjack/double']].map(([label, path]) => (
                  <button key={label} className={label === 'Double' ? 'ghost' : 'btn2'} onClick={async () => {
                    try {
                      const d = await api(path, { method: 'POST', body: {} });
                      setMe(d.user); setBj(d.game);
                    } catch (e) { banner(e.message); }
                  }}>{label}</button>
                ))}
              </div>
            </div>
            <div className="band">🏆 Leaderboard</div>
            <div className="card">
              <div className="row" style={{ marginBottom: 8 }}>
                <button className={lbBy === 'xp' ? 'btn' : 'ghost'}
                  onClick={() => { setLbBy('xp'); loadLeaderboard('xp'); }}>⭐ XP / Level</button>
                <button className={lbBy === 'coins' ? 'btn' : 'ghost'}
                  onClick={() => { setLbBy('coins'); loadLeaderboard('coins'); }}>🪙 Koin</button>
              </div>
              {leaderboard.map((e) => (
                <div key={e.username} className="conv" onClick={() => openPm(e.username)}>
                  <b style={{ flex: '0 0 44px' }}>
                    {e.rank === 1 ? '🥇' : e.rank === 2 ? '🥈' : e.rank === 3 ? '🥉' : '#' + e.rank}
                  </b>
                  <b style={{ flex: 1 }}>
                    {e.online ? <span className="dot">●</span> : null} {e.displayName || e.username}
                    {' '}<LevelBadge level={e.level} />
                    <br /><span className="last">@{e.username}</span>
                  </b>
                  <span><b>{lbBy === 'coins'
                    ? Number(e.coins).toLocaleString('id-ID') + ' koin'
                    : Number(e.xp).toLocaleString('id-ID') + ' XP'}</b></span>
                </div>
              ))}
              {!leaderboard.length && <p className="mut">Belum ada data.</p>}
              <p className="mut">Tap nama untuk membuka PM.</p>
            </div>
          </div>
        )}

        {tab === 'profile' && profile && (
          <div>
            <div className="card">
              <img className="avatar" alt="Foto profil"
                src={profile.avatarUrl ? API + profile.avatarUrl : '/assets/logo.png'}
                style={profile.frame ? { border: `4px solid ${profile.frame.color}`, boxShadow: `0 0 0 3px ${profile.frame.color}55, 0 0 14px ${profile.frame.color}` } : undefined} />
              <div className="row" style={{ maxWidth: 320, marginTop: 10 }}>
                <ImageButtons maxDim={512} onImage={async ({ blob }) => {
                  try {
                    const d = await apiBinary('/api/me/avatar', blob);
                    setMe(d.user); setProfile({ ...d.user });
                    banner('Foto profil tersimpan.', true);
                  } catch (e) { banner(e.message); }
                }} />
                {profile.avatarUrl && (
                  <button className="ghost" onClick={async () => {
                    try {
                      const d = await api('/api/me/avatar', { method: 'DELETE' });
                      setMe(d.user); setProfile({ ...d.user });
                      banner('Foto profil dihapus.', true);
                    } catch (e) { banner(e.message); }
                  }}>Hapus foto</button>
                )}
              </div>
              <p className="mut">📷 ambil dari kamera, 🖼️ pilih dari file. Foto profil gratis.</p>
              <h2 style={{ margin: 0 }}>{profile.displayName} (@{profile.username})</h2>
              <p className="mut">Level {profile.level} · {fmt(profile.coins)} koin · {profile.role}</p>
              <label>Nama tampilan</label>
              <input value={profile.displayName || ''}
                onChange={(e) => setProfile({ ...profile, displayName: e.target.value })} />
              <label>Status</label>
              <input value={profile.status || ''}
                onChange={(e) => setProfile({ ...profile, status: e.target.value })} />
              <label>Bio</label>
              <textarea rows="3" value={profile.bio || ''}
                onChange={(e) => setProfile({ ...profile, bio: e.target.value })} />
              <label>Kota</label>
              <input value={profile.city || ''}
                onChange={(e) => setProfile({ ...profile, city: e.target.value })} />
              <p><button className="btn" onClick={async () => {
                try {
                  const d = await api('/api/me', {
                    method: 'PATCH',
                    body: {
                      displayName: (profile.displayName || '').trim(),
                      status: (profile.status || '').trim(),
                      bio: (profile.bio || '').trim(),
                      city: (profile.city || '').trim(),
                    },
                  });
                  setMe(d.user); banner('Profil tersimpan.', true); loadProfile();
                } catch (e) { banner(e.message); }
              }}>Simpan Profil</button></p>
            </div>
            <div className="band">🔔 Notifikasi</div>
            <div className="card">
              {notifPerm === 'granted' && <p className="mut" style={{ margin: 0 }}>
                Notifikasi browser aktif. PM, gift, dan permintaan beli koin akan muncul
                sebagai notifikasi saat tab Miggy tidak terlihat. (Tab tertutup total belum bisa —
                itu butuh push server.)</p>}
              {notifPerm === 'default' && <>
                <p className="mut">Aktifkan supaya PM, gift, dan permintaan beli koin muncul
                  sebagai notifikasi browser saat tab tidak terlihat.</p>
                <button className="btn2" onClick={askNotif}>Aktifkan Notifikasi</button>
              </>}
              {notifPerm === 'denied' && <p className="mut" style={{ margin: 0 }}>
                Notifikasi diblokir browser. Aktifkan lewat pengaturan situs (ikon gembok di
                alamat browser) lalu muat ulang halaman.</p>}
              {notifPerm === 'unsupported' && <p className="mut" style={{ margin: 0 }}>
                Browser ini tidak mendukung notifikasi.</p>}
            </div>
            <div className="band">🔑 Ganti Sandi</div>
            <div className="card">
              <p className="mut">Isi sandi baru (minimal 6 karakter). Sandi lama tidak perlu diisi karena kamu sedang login. Sandi baru langsung berlaku untuk login berikutnya di web dan aplikasi.</p>
              <label>Sandi baru</label>
              <input type="password" autoComplete="new-password" value={newPass}
                onChange={(e) => setNewPass(e.target.value)} />
              <label>Ulangi sandi baru</label>
              <input type="password" autoComplete="new-password" value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)} />
              <p><button className="btn" onClick={async () => {
                if (newPass.length < 6) return banner('Sandi baru minimal 6 karakter.');
                if (newPass !== confirmPass) return banner('Ulangi sandi baru tidak sama.');
                try {
                  await api('/api/me/password', { method: 'POST', body: { newPassword: newPass } });
                  setNewPass(''); setConfirmPass('');
                  banner('Sandi berhasil diganti.', true);
                } catch (e) { banner(e.message); }
              }}>Ganti Sandi</button></p>
            </div>
            <div className="band">🎁 Gift diterima</div>
            <div className="mut">
              {received.length ? received.map((x, i) => {
                const gf = x.gift || {};
                return (
                  <div key={i}>
                    {gf.icon
                      ? <img src={giftIcon(gf.icon)} width="28" style={{ verticalAlign: 'middle' }} alt="" />
                      : (gf.emoji || '🎁')}{' '}
                    <b>{gf.name || 'Gift'}</b> dari {x.from?.username || '-'}
                  </div>
                );
              }) : 'Belum ada gift diterima.'}
            </div>
          </div>
        )}
      </main>
      <aside className={'side right' + (drawer === 'right' ? ' open' : '')}>
        <div style={{ textAlign: 'center' }}>
          <img className="avatar" alt="Foto profil" style={{ margin: '0 auto', ...(me.frame ? { border: `4px solid ${me.frame.color}`, boxShadow: `0 0 0 3px ${me.frame.color}55, 0 0 14px ${me.frame.color}` } : {}) }}
            src={me.avatarUrl ? API + me.avatarUrl : '/assets/logo.png'} />
          <div style={{ fontWeight: 800, marginTop: 8, color: me.nameColor ? me.nameColor.color : undefined }}>
            {me.badge ? me.badge.emoji + ' ' : ''}{me.displayName || me.username}
          </div>
          <div className="mut">@{me.username} <LevelBadge level={me.level} size={22} /></div>
          {me.title && <div className="mut">{me.title}</div>}
          <div className="mut">🪙 {fmt(me.coins)} koin</div>
        </div>
        <button className={tab === 'profile' ? 'on' : ''} onClick={() => { gotoTab('profile'); setDrawer(''); }}>👤 Profil & Pengaturan</button>
        {notifPerm === 'default' && (
          <button onClick={askNotif}>🔔 Aktifkan notifikasi</button>
        )}
        <button onClick={() => { gotoTab('shop'); setDrawer(''); }}>✨ Kosmetik</button>
        <button onClick={logout}>🚪 Keluar akun</button>
      </aside>
      </div>
      {toastState && (
        <div className="toast" style={toastState.onClick ? { cursor: 'pointer' } : undefined}
          onClick={() => { toastState.onClick?.(); setToastState(null); }}>
          {toastState.text}
        </div>
      )}
    </section>
  );
}
