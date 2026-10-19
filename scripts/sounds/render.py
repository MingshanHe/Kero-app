# Kero focus sounds, rendered offline. Everything is generated on a circular buffer (FFT filtering,
# periodic modulation, events wrapping around the end), so each file loops without a seam.
import numpy as np, json, subprocess, sys, os
SR = 48000
L = 60.0
N = int(SR * L)
PAD = 0.25
OUT = sys.argv[1] if len(sys.argv) > 1 else "out"
os.makedirs(OUT, exist_ok=True)
freqs = np.fft.rfftfreq(N, 1 / SR)

def rng(seed):
    return np.random.default_rng(seed)

def shaped(r, slope, lo=20, hi=None):
    """Noise with amplitude ~ f^-slope/2 (0 white, 1 pink, 2 brown), band-limited, circular."""
    X = np.fft.rfft(r.standard_normal(N))
    f = np.maximum(freqs, 1.0)
    X *= f ** (-slope / 2)
    X[freqs < lo] *= (freqs[freqs < lo] / lo) ** 2
    if hi:
        X *= 1 / np.sqrt(1 + (freqs / hi) ** 8)
    y = np.fft.irfft(X, N)
    return y / np.std(y)

def band(x, lo, hi, order=4):
    """Circular band-pass (smooth, Butterworth-like magnitude)."""
    X = np.fft.rfft(x)
    f = np.maximum(freqs, 1e-3)
    g = 1.0
    if lo:
        g = g / np.sqrt(1 + (lo / f) ** (2 * order))
    if hi:
        g = g / np.sqrt(1 + (f / hi) ** (2 * order))
    return np.fft.irfft(X * g, N)

def smooth_periodic(r, cycles_max, n=N):
    """A smooth random curve that repeats exactly over the buffer (values about -1..1)."""
    k = np.arange(1, cycles_max + 1)
    a = r.standard_normal(len(k)) / k
    ph = r.uniform(0, 2 * np.pi, len(k))
    t = np.arange(n) / n
    y = (a[:, None] * np.sin(2 * np.pi * k[:, None] * t[None, :] + ph[:, None])).sum(0)
    return y / (np.abs(y).max() + 1e-9)

def add_event(buf, start, ev):
    """Add an event at sample `start`, wrapping past the end."""
    n = len(ev)
    idx = (start + np.arange(n)) % N
    np.add.at(buf, idx, ev)

def reverb(x, r, decay=0.6, wet=0.15, pre=0.01):
    n = int(SR * decay * 2.5)
    t = np.arange(n) / SR
    ir = r.standard_normal(n) * np.exp(-t / (decay / 6.9 * 2.3))
    ir[: int(SR * pre)] = 0
    ir = band(np.pad(ir, (0, N - n)), 200, 7000)[:]
    ir /= np.sqrt((ir ** 2).sum()) + 1e-9
    y = np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(ir), N)
    return x * (1 - wet) + y * wet * (np.std(x) / (np.std(y) + 1e-9))

def pan(x, p):
    """Equal-power pan, p in -1..1."""
    a = (p + 1) * np.pi / 4
    return np.cos(a) * x, np.sin(a) * x

def finish(name, L_, R_, rms_db=-21.0):
    st = np.stack([L_, R_], 1)
    st -= st.mean(0)
    rms = np.sqrt((st ** 2).mean())
    st *= 10 ** (rms_db / 20) / (rms + 1e-12)
    peak = np.abs(st).max()
    lim = 10 ** (-1.5 / 20)
    if peak > lim * 0.6:  # soft knee: untouched below 60 % of the limit, never above it
        k = lim * 0.6
        a = np.abs(st)
        over = a > k
        st[over] = np.sign(st[over]) * (k + (lim - k) * np.tanh((a[over] - k) / (lim - k)))
    p = int(SR * PAD)
    padded = np.concatenate([st[-p:], st, st[:p]])
    raw = os.path.join(OUT, name + ".f32")
    padded.astype(np.float32).tofile(raw)
    out = os.path.join(OUT, name + ".m4a")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", raw, "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out], check=True)
    os.remove(raw)
    print(name, f"{os.path.getsize(out)/1024:.0f} KB", f"peak {20*np.log10(np.abs(st).max()):.1f} dB")

def drops(buf_l, buf_r, r, rate, f_lo, f_hi, tau_lo, tau_hi, amp_sigma=0.9, bubble_frac=0.35, spread=0.9):
    n_ev = int(rate * L)
    starts = r.integers(0, N, n_ev)
    for s in starts:
        tau = r.uniform(tau_lo, tau_hi)
        n = int(SR * tau * 5)
        t = np.arange(n) / SR
        a = np.exp(r.normal(0, amp_sigma)) * 0.02
        if r.random() < bubble_frac:
            f0 = np.exp(r.uniform(np.log(f_lo), np.log(f_hi)))
            f = f0 * (1 + 0.15 * t / tau)
            ev = np.sin(2 * np.pi * np.cumsum(f) / SR + r.uniform(0, 6.28)) * np.exp(-t / tau) * (1 - np.exp(-t / 0.0004))
        else:
            m = max(8, int(SR * r.uniform(0.0006, 0.0025)))
            ev = r.standard_normal(m) * np.exp(-np.arange(m) / (m / 3))
            ev = np.convolve(ev, [1, -0.85], mode="same")  # tilt up: an impact
            a *= 0.8
        p = r.uniform(-spread, spread)
        l, rr = pan(ev * a, p)
        add_event(buf_l, s, l)
        add_event(buf_r, s, rr)

def render_rain(name, seed, rate, bed_level, thunder=0):
    r = rng(seed)
    bl = band(shaped(r, 1.0), 500, 9000) * bed_level
    br = band(shaped(r, 1.0), 500, 9000) * bed_level
    mod = 1 + 0.18 * smooth_periodic(r, 6)
    bl *= mod; br *= mod
    dl = np.zeros(N); dr = np.zeros(N)
    drops(dl, dr, r, rate, 1800, 7500, 0.002, 0.008)
    # a few bigger drops closer by
    drops(dl, dr, r, rate * 0.04, 700, 2200, 0.006, 0.02, amp_sigma=0.6, bubble_frac=0.6, spread=0.6)
    dl = band(dl, 150, 11000); dr = band(dr, 150, 11000)
    low = band(shaped(r, 2.0), 30, 220) * bed_level * 0.6
    L_ = bl + dl * (np.std(bl) / (np.std(dl) + 1e-9)) * 0.9 + low
    R_ = br + dr * (np.std(br) / (np.std(dr) + 1e-9)) * 0.9 + low
    if thunder:
        for i in range(thunder):
            dur = r.uniform(6, 9)
            n = int(SR * dur)
            t = np.arange(n) / SR
            env = np.zeros(n)
            for k in range(r.integers(2, 5)):
                t0 = r.uniform(0, 2.5)
                att = r.uniform(0.08, 0.5)
                tau = r.uniform(1.2, 2.8)
                e = np.where(t < t0, 0, np.where(t < t0 + att, (t - t0) / att, np.exp(-(t - t0 - att) / tau)))
                env += e * r.uniform(0.5, 1.0)
            body = np.pad(r.standard_normal(n), (0, N - n))
            body = band(body, 25, 180, order=3)[:n]
            crack = band(np.pad(r.standard_normal(n), (0, N - n)), 150, 900)[:n] * np.exp(-t / 0.6) * 0.3
            th = (body / (np.std(body) + 1e-9) + crack / (np.std(crack) + 1e-9) * 0.25) * env
            th *= np.std(L_) * 2.2
            s = int(r.uniform(0.1, 0.9) * N) if thunder == 1 else int((i + r.uniform(0.15, 0.6)) / thunder * N)
            p = r.uniform(-0.5, 0.5)
            a, b = pan(th, p)
            add_event(L_, s, a); add_event(R_, s, b)
    L_ = reverb(L_, r, 0.9, 0.12); R_ = reverb(R_, r, 0.9, 0.12)
    # Soften the top end (rain heard through a window rather than next to the ear).
    L_ = band(L_, None, 7000, order=2); R_ = band(R_, None, 7000, order=2)
    finish(name, L_, R_)

def render_waves(name, seed):
    r = rng(seed)
    n_waves = 6
    lens = r.uniform(8.5, 11.5, n_waves)
    lens = lens / lens.sum() * L
    starts = np.concatenate([[0], np.cumsum(lens)[:-1]])
    env_low = np.zeros(N); env_hi = np.zeros(N)
    for s, ln in zip(starts, lens):
        n = int(SR * (ln + 6))
        t = np.arange(n) / SR
        crash = ln * r.uniform(0.45, 0.6)
        rise = np.clip(t / crash, 0, 1) ** 2
        after = np.exp(-np.clip(t - crash, 0, None) / r.uniform(2.5, 4.0))
        el = np.where(t < crash, 0.35 + 0.65 * rise, after * 1.0) * r.uniform(0.8, 1.1)
        eh = np.where(t < crash, rise ** 4 * 0.6, after ** 1.3) * r.uniform(0.7, 1.1)
        add_event(env_low, int(s * SR), el)
        add_event(env_hi, int(s * SR), eh)
    env_low /= env_low.max(); env_hi /= env_hi.max()
    out = []
    for ch in range(2):
        rumble = band(shaped(r, 2.0), 30, 500)
        mid = band(shaped(r, 1.0), 250, 2500)
        foam = band(shaped(r, 0.6), 1500, 9000)
        sh = int(SR * 0.12) * ch
        el = np.roll(env_low, sh); eh = np.roll(env_hi, sh)
        x = rumble * (0.25 + el) * 1.0 + mid * (0.1 + eh * 0.9) * 0.6 + foam * eh ** 1.5 * 0.35
        out.append(x)
    L_ = reverb(out[0], r, 1.2, 0.1); R_ = reverb(out[1], r, 1.2, 0.1)
    finish(name, L_, R_)

def render_stream(name, seed):
    r = rng(seed)
    out = []
    for ch in range(2):
        bed = band(shaped(r, 1.0), 300, 6000) * (1 + 0.15 * smooth_periodic(r, 8))
        b = np.zeros(N)
        for s in r.integers(0, N, int(220 * L)):
            f0 = np.exp(r.uniform(np.log(350), np.log(2600)))
            tau = r.uniform(0.004, 0.022)
            n = int(SR * tau * 5)
            t = np.arange(n) / SR
            f = f0 * (1 + r.uniform(0.15, 0.5) * t / tau)
            ev = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / tau) * (1 - np.exp(-t / 0.0008))
            add_event(b, s, ev * np.exp(r.normal(0, 0.7)))
        for s in r.integers(0, N, int(6 * L)):  # gurgles
            f0 = r.uniform(140, 320); tau = r.uniform(0.03, 0.07)
            n = int(SR * tau * 5); t = np.arange(n) / SR
            ev = np.sin(2 * np.pi * np.cumsum(f0 * (1 + 0.3 * t / tau)) / SR) * np.exp(-t / tau) * (1 - np.exp(-t / 0.003))
            add_event(b, s, ev * 1.5)
        b = band(b, 120, 7000)
        x = bed * 0.55 + b / (np.std(b) + 1e-9) * 0.75
        out.append(x)
    L_ = reverb(out[0], r, 0.7, 0.18); R_ = reverb(out[1], r, 0.7, 0.18)
    L_ = band(L_, None, 8000, order=2); R_ = band(R_, None, 8000, order=2)
    finish(name, L_, R_)

def render_fire(name, seed):
    r = rng(seed)
    flick = 1 + 0.35 * smooth_periodic(r, 40)
    out = []
    for ch in range(2):
        rumble = band(shaped(r, 2.0), 30, 350) * flick
        hiss = band(shaped(r, 1.0), 1800, 8000) * 0.12 * (1 + 0.5 * smooth_periodic(r, 30))
        out.append(rumble + hiss)
    cl = np.zeros(N); cr = np.zeros(N)
    t_ = 0.0
    while t_ < L:
        t_ += r.exponential(1 / 5.5)
        burst = r.integers(1, 6)
        p = r.uniform(-0.6, 0.6)
        big = r.random() < 0.08
        for k in range(burst):
            s = int((t_ + k * r.uniform(0.002, 0.02)) * SR) % N
            m = int(SR * (r.uniform(0.003, 0.008) if big else r.uniform(0.0004, 0.002)))
            ev = r.standard_normal(m) * np.exp(-np.arange(m) / (m / 4))
            fc = r.uniform(400, 1100) if big else np.exp(r.uniform(np.log(1200), np.log(6000)))
            ev = band(np.pad(ev, (0, N - m)), fc * 0.6, fc * 1.6, order=2)[: m + 200]
            a = np.exp(r.normal(0, 0.8)) * (3 if big else 1)
            l, rr = pan(ev * a, p)
            add_event(cl, s, l); add_event(cr, s, rr)
    sc = np.std(out[0]) / (np.std(cl) + 1e-9)
    L_ = reverb(out[0] + cl * sc * 1.4, r, 0.5, 0.15); R_ = reverb(out[1] + cr * sc * 1.4, r, 0.5, 0.15)
    L_ = band(L_, None, 6500, order=2); R_ = band(R_, None, 6500, order=2)
    finish(name, L_, R_)

def render_wind(name, seed):
    r = rng(seed)
    gust = 0.5 + 0.5 * smooth_periodic(r, 10)
    out = []
    for ch in range(2):
        base = shaped(r, 1.0)
        bands = [(80, 220), (180, 450), (380, 900), (800, 1800)]
        x = np.zeros(N)
        for i, (lo, hi) in enumerate(bands):
            g = (1 - gust) ** 1.5 if i == 0 else gust ** (0.6 + i * 0.5)
            x += band(base, lo, hi, order=3) * (0.4 + g) * [1.0, 0.8, 0.55, 0.3][i]
        out.append(x * (0.5 + gust))
    finish(name, reverb(out[0], r, 1.0, 0.1), reverb(out[1], r, 1.0, 0.1))

def render_night(name, seed):
    r = rng(seed)
    out = [band(shaped(r, 1.5), 60, 1500) * 0.25 * (1 + 0.3 * smooth_periodic(r, 6)) for _ in range(2)]
    for c in range(5):
        fc = r.uniform(4100, 5200)
        level = r.uniform(0.25, 1.0)
        p = r.uniform(-0.85, 0.85)
        far = r.uniform(0, 1)
        x = np.zeros(N)
        t = 0.0
        period = r.uniform(0.45, 0.9)
        while t < L:
            pulses = r.integers(2, 5)
            for k in range(pulses):
                n = int(SR * 0.014)
                tt = np.arange(n) / SR
                rough = 1 + 0.35 * np.sin(2 * np.pi * 180 * tt)
                ev = (np.sin(2 * np.pi * fc * tt) + 0.18 * np.sin(4 * np.pi * fc * tt)) * rough * np.sin(np.pi * tt / tt[-1]) ** 2
                add_event(x, int((t + k * 0.03) * SR) % N, ev)
            t += period * r.uniform(0.85, 1.15)
            if r.random() < 0.06:
                t += r.uniform(1, 4)  # a pause
        if far > 0.5:
            x = band(x, 1500, 4500 + 1500 * (1 - far))
        l, rr = pan(x * level * 0.5, p)
        out[0] += l; out[1] += rr
    finish(name, reverb(out[0], r, 1.4, 0.25), reverb(out[1], r, 1.4, 0.25), rms_db=-23)

def render_noise(name, seed, slope, hi, lo=25, rms=-21):
    r = rng(seed)
    a = shaped(r, slope, lo, hi); b = shaped(r, slope, lo, hi)
    finish(name, a, b, rms_db=rms)

render_rain("rain", 11, rate=260, bed_level=0.6)
render_rain("storm", 12, rate=1300, bed_level=1.0, thunder=2)
render_waves("waves", 21)
render_stream("stream", 31)
render_fire("fire", 41)
render_wind("wind", 51)
render_night("night", 61)
render_noise("brown", 71, 2.0, 1800)
render_noise("pink", 72, 1.0, 9000)
render_noise("white", 73, 0.0, 11000, rms=-26)
json.dump({"pad": PAD, "loop": L}, open(os.path.join(OUT, "manifest.json"), "w"))
