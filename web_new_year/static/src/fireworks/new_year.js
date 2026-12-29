/* New Year fireworks for Odoo 18 (Softweb Smart Solution).
 *
 * A short show plays a few times a minute: rockets go up and burst into coloured sparks, and the
 * year appears in golden glitter (it forms, sparkles, then falls away).
 * - everything is drawn on ONE canvas that never takes a click (pointer-events: none);
 * - the animation loop runs only while a show is on screen, nothing runs between two shows;
 * - stops while the browser tab is hidden and for users who asked their computer for less motion.
 */
import { _t } from "@web/core/l10n/translation";
import { browser } from "@web/core/browser/browser";
import { registry } from "@web/core/registry";
import { Component, onMounted, onWillUnmount, useState } from "@odoo/owl";

const STORAGE_KEY = "odoo.web_new_year.on";
const SHOW_EVERY_MS = 20000; // 3 shows a minute
const MAX_DPR = 1.5;
const GRAVITY = 140; // px/s²

const BURST_COLORS = [
    ["#9b4dff", "#c58cff", "#6a1fd1"], // purple
    ["#3d5afe", "#7c8cff", "#1a2fb8"], // blue
    ["#ff3d7f", "#ff8fb3", "#c2185b"], // pink
    ["#00b894", "#55efc4", "#00806a"], // green
    ["#ff9f1a", "#ffd166", "#e17000"], // orange
    ["#d4a017", "#ffd700", "#fff1b8"], // gold
];
const RAINBOW = ["#ff4d4d", "#ff9f1a", "#ffd60a", "#4cd964", "#1ec8ff", "#3d5afe", "#b04dff", "#ff4dc4"];
// from light (top of the letters) to deep gold (bottom)
const GOLD_SHADES = ["#fff1b8", "#ffe08a", "#ffd966", "#f5c542", "#e6b422", "#d4a017", "#b8860b", "#a87900"];

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);

/** The year to celebrate: in December already the coming one. */
export function newYear(date = new Date()) {
    return date.getMonth() === 11 ? date.getFullYear() + 1 : date.getFullYear();
}

/** On by default from 20 December to 15 January. */
export function inSeason(date = new Date()) {
    const m = date.getMonth();
    const d = date.getDate();
    return (m === 11 && d >= 20) || (m === 0 && d <= 15);
}

class FireworksEngine {
    constructor() {
        this.canvas = null;
        this.ctx = null;
        this.running = false; // switched on
        this.frame = null;
        this.timer = null;
        this.last = 0;
        this.clock = 0; // seconds of animation
        this.queue = []; // [{at, run}] events still to come in the current show
        this.rockets = [];
        this.sparks = [];
        this.glitters = []; // golden years
        this.embers = []; // small falling sparks: rocket tails, crackles, golden dust
        this.flashes = [];
        this.sprites = new Map();
        this.textCache = new Map();
        this.showCount = 0;
        this.loop = this.loop.bind(this);
        this.onResize = () => this.resize();
        this.onVisibility = () => {
            if (document.hidden) {
                this.pause();
            } else if (this.running) {
                this.schedule(1500);
            }
        };
    }

    get reducedMotion() {
        return browser.matchMedia && browser.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    get busy() {
        return (
            this.queue.length ||
            this.rockets.length ||
            this.sparks.length ||
            this.glitters.length ||
            this.embers.length ||
            this.flashes.length
        );
    }

    // ------------------------------------------------------------------ on / off

    start() {
        if (this.running) {
            return;
        }
        this.running = true;
        browser.addEventListener("resize", this.onResize);
        document.addEventListener("visibilitychange", this.onVisibility);
        this.schedule(800);
    }

    stop() {
        this.running = false;
        clearTimeout(this.timer);
        this.timer = null;
        browser.removeEventListener("resize", this.onResize);
        document.removeEventListener("visibilitychange", this.onVisibility);
        this.clear();
    }

    /** Play the next show in `ms`, then every SHOW_EVERY_MS. */
    schedule(ms) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.timer = null;
            if (!this.running) {
                return;
            }
            if (!document.hidden && !this.reducedMotion) {
                this.playShow();
            }
            this.schedule(SHOW_EVERY_MS);
        }, ms);
    }

    pause() {
        clearTimeout(this.timer);
        this.timer = null;
        this.clear();
    }

    clear() {
        if (this.frame) {
            cancelAnimationFrame(this.frame);
            this.frame = null;
        }
        this.queue = [];
        this.rockets = [];
        this.sparks = [];
        this.glitters = [];
        this.embers = [];
        this.flashes = [];
        if (this.canvas) {
            this.canvas.remove();
        }
    }

    // ------------------------------------------------------------------ canvas

    mount() {
        if (!this.canvas) {
            this.canvas = document.createElement("canvas");
            this.canvas.className = "o_web_new_year";
            this.canvas.setAttribute("aria-hidden", "true");
            this.ctx = this.canvas.getContext("2d");
        }
        if (!this.canvas.isConnected) {
            document.body.appendChild(this.canvas);
            this.resize();
        }
    }

    resize() {
        if (!this.canvas) {
            return;
        }
        const dpr = Math.min(browser.devicePixelRatio || 1, MAX_DPR);
        this.width = browser.innerWidth;
        this.height = browser.innerHeight;
        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        // light page or dark theme: decides how the lights are drawn
        const rgb = (getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255, 255, 255]).map(Number);
        this.light = rgb.length < 4 || rgb[3] !== 0 ? (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 > 0.6 : true;
    }

    // ------------------------------------------------------------------ the show

    /**
     * One show of about 7 seconds: rockets of different kinds and golden years, mixed.
     * Every third show is a finale with more rockets close together.
     */
    playShow() {
        this.mount();
        this.showCount += 1;
        const finale = this.showCount % 3 === 0;
        const t0 = this.clock;
        const rockets = finale ? 8 : 3 + Math.floor(Math.random() * 3);
        for (let i = 0; i < rockets; i++) {
            const at = finale ? i * rand(0.25, 0.5) + (i > 4 ? 0.8 : 0) : i * rand(0.7, 1.3);
            this.queue.push({ at: t0 + at, run: () => this.launch() });
        }
        const years = finale ? 2 : 1 + Math.floor(Math.random() * 2);
        for (let i = 0; i < years; i++) {
            this.queue.push({ at: t0 + 0.5 + i * rand(1.8, 2.6), run: () => this.addYear(i === 0) });
        }
        this.queue.sort((a, b) => a.at - b.at);
        if (!this.frame) {
            this.last = 0;
            this.frame = requestAnimationFrame(this.loop);
        }
    }

    /** A soft round light of a colour, drawn once and reused (much cheaper than shadowBlur). */
    sprite(color) {
        // on a dark page the lights get a white-hot centre; on a light page a white centre would
        // look like a hole, so the colour goes right to the middle there
        const key = `${color}|${this.light ? 1 : 0}`;
        let s = this.sprites.get(key);
        if (!s) {
            s = document.createElement("canvas");
            s.width = s.height = 64;
            const g = s.getContext("2d");
            const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
            grad.addColorStop(0, this.light ? color : "#ffffff");
            grad.addColorStop(this.light ? 0.22 : 0.18, color);
            grad.addColorStop(0.45, color + (this.light ? "40" : "55"));
            grad.addColorStop(1, color + "00");
            g.fillStyle = grad;
            g.fillRect(0, 0, 64, 64);
            this.sprites.set(key, s);
        }
        return s;
    }

    glow(color, x, y, r, alpha) {
        if (alpha <= 0.01) {
            return;
        }
        this.ctx.globalAlpha = Math.min(alpha, 1);
        this.ctx.drawImage(this.sprite(color), x - r, y - r, r * 2, r * 2);
    }

    launch() {
        const x = rand(this.width * 0.1, this.width * 0.9);
        this.rockets.push({
            x,
            y: this.height + 5,
            tx: x + rand(-90, 90),
            ty: rand(this.height * 0.12, this.height * 0.48),
            sx: x,
            sy: this.height + 5,
            t: 0,
            dur: rand(0.9, 1.3),
            kind: pick(["peony", "peony", "ring", "willow", "crackle", "double"]),
        });
    }

    explode(x, y, kind) {
        const scale = Math.min(1, this.width / 1300 + 0.35);
        let colors = pick(BURST_COLORS);
        const rainbow = kind === "peony" && Math.random() < 0.3;
        if (kind === "willow") {
            colors = ["#ffcf4d", "#f5b91a", "#ffe8a3"];
        }
        const main = colors[0];
        this.flashes.push({ x, y, color: main, t: 0, r: 150 * scale });

        const spark = (a, v, opts = {}) => {
            this.sparks.push({
                x,
                y,
                vx: Math.cos(a) * v,
                vy: Math.sin(a) * v,
                life: 0,
                trail: [],
                trailLen: 6,
                ttl: rand(1.2, 1.9),
                drag: 0.35,
                fall: 1,
                w: rand(1.4, 2.2),
                color: pick(colors),
                ...opts,
            });
        };

        const count = Math.round(rand(90, 130) * scale);
        const power = rand(190, 290) * (0.75 + scale * 0.25);
        if (kind === "ring") {
            // a flat ring, tilted like a plate seen from the side
            const tilt = rand(0, Math.PI);
            const flat = rand(0.35, 0.7);
            for (let i = 0; i < count; i++) {
                const a = (i / count) * Math.PI * 2;
                const ex = Math.cos(a);
                const ey = Math.sin(a) * flat;
                const ang = Math.atan2(ex * Math.sin(tilt) + ey * Math.cos(tilt), ex * Math.cos(tilt) - ey * Math.sin(tilt));
                spark(ang, power * Math.hypot(ex, ey) * rand(0.95, 1.05), { ttl: rand(1.3, 1.7) });
            }
            // and a small core of another colour
            const core = pick(BURST_COLORS);
            for (let i = 0; i < 24; i++) {
                spark(rand(0, Math.PI * 2), power * rand(0.1, 0.3), { color: pick(core), ttl: rand(0.8, 1.2) });
            }
        } else if (kind === "willow") {
            // long golden trails that hang and droop slowly
            for (let i = 0; i < count; i++) {
                spark(rand(0, Math.PI * 2), power * rand(0.4, 1), {
                    ttl: rand(2.2, 3),
                    drag: 0.25,
                    fall: 0.55,
                    trailLen: 16,
                    w: rand(1.1, 1.8),
                });
            }
        } else if (kind === "double") {
            const inner = pick(BURST_COLORS.filter((c) => c !== colors));
            for (let i = 0; i < count; i++) {
                spark((i / count) * Math.PI * 2 + rand(-0.04, 0.04), power * rand(0.85, 1));
            }
            for (let i = 0; i < count / 2; i++) {
                spark(rand(0, Math.PI * 2), power * rand(0.3, 0.5), { color: pick(inner) });
            }
        } else {
            // peony and crackle: a full sphere of glowing stars
            for (let i = 0; i < count; i++) {
                spark((i / count) * Math.PI * 2 + rand(-0.05, 0.05), power * rand(0.35, 1), {
                    color: rainbow ? RAINBOW[Math.floor((i / count) * RAINBOW.length)] : pick(colors),
                    crackle: kind === "crackle" && Math.random() < 0.6,
                });
            }
        }
    }

    /** Text as points: drawn once in a hidden canvas, then sampled. */
    textPoints(text, font, W, H, step) {
        const key = `${text}|${font}`;
        let points = this.textCache.get(key);
        if (points) {
            return points;
        }
        const c = document.createElement("canvas");
        c.width = W;
        c.height = H;
        const g = c.getContext("2d");
        g.fillStyle = "#000";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.font = font;
        g.fillText(text, W / 2, H / 2);
        const data = g.getImageData(0, 0, W, H).data;
        points = [];
        for (let y = 0; y < H; y += step) {
            for (let x = 0; x < W; x += step) {
                if (data[(y * W + x) * 4 + 3] > 120) {
                    // in text widths, centred; v = 0 at the top of the letters, 1 at the bottom
                    points.push([(x - W / 2) / W, (y - H / 2) / W, y / H]);
                }
            }
        }
        this.textCache.set(key, points);
        return points;
    }

    addYear(withGreeting) {
        const size = Math.max(200, Math.min(440, this.width * 0.27)); // text width in px
        const margin = size * 0.6;
        // a few random places, keep the one farthest from the years already on screen
        let cx = 0;
        let cy = 0;
        let best = -1;
        for (let i = 0; i < 6; i++) {
            const x = rand(margin, Math.max(margin + 1, this.width - margin));
            const y = rand(this.height * 0.2, this.height * 0.75);
            const near = Math.min(Infinity, ...this.glitters.map((g) => Math.hypot(g.cx - x, g.cy - y)));
            if (near > best) {
                [cx, cy, best] = [x, y, near];
            }
        }
        const angle = rand(-0.3, 0.1);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const unit = size / 300;

        const year = this.textPoints(
            String(newYear()),
            'italic 900 150px Georgia, "Times New Roman", serif',
            520,
            180,
            4
        ).map((p) => [...p, 0, 1]);
        const greeting = withGreeting
            ? this.textPoints(
                  _t("Happy New Year"),
                  'italic 700 64px "Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive',
                  620,
                  100,
                  3
              ).map(([x, y, v]) => [x * 0.75, y * 0.75 + 0.2, v, 1, 0.45])
            : [];

        const parts = [...year, ...greeting].map(([px, py, v, , sz]) => {
            const x = px * size;
            const y = py * size;
            const a = rand(0, Math.PI * 2);
            const d = rand(0.05, 0.55) * size;
            // golden shading: light at the top of the letters, deep gold at the bottom
            const shade = Math.min(GOLD_SHADES.length - 1, Math.max(0, Math.round(v * (GOLD_SHADES.length - 1) + rand(-1.2, 1.2))));
            return {
                tx: cx + x * cos - y * sin,
                ty: cy + x * sin + y * cos,
                // they fly out of a golden burst at the centre, overshoot a little, then settle
                sx: cx + Math.cos(a) * d * 0.25,
                sy: cy + Math.sin(a) * d * 0.25,
                ox: Math.cos(a) * d * 0.25,
                oy: Math.sin(a) * d * 0.25,
                delay: rand(0, 0.3),
                r: rand(1.1, 2.5) * unit * sz,
                color: GOLD_SHADES[shade],
                tw: rand(0, Math.PI * 2), // twinkle phase
                vx: rand(-45, 45),
                vy: rand(-40, 5),
                star: sz === 1 && Math.random() < 0.03, // a few twinkle as 4-point stars
                along: (px + 0.5) * cos, // position along the text, for the shine
            };
        });
        this.flashes.push({ x: cx, y: cy, color: "#ffd54a", t: 0, r: size * 0.55 });
        // form 0 → 1 s, sparkle with a light sweeping across → 3 s, fall away → 4.8 s
        this.glitters.push({ t: 0, cx, cy, parts, form: 1, hold: 3, end: 4.8, unit });
    }

    // ------------------------------------------------------------------ animation

    loop(now) {
        const dt = this.last ? Math.min((now - this.last) / 1000, 0.05) : 1 / 60;
        this.last = now;
        this.clock += dt;
        while (this.queue.length && this.queue[0].at <= this.clock) {
            this.queue.shift().run();
        }
        this.update(dt);
        this.draw();
        if (this.busy && this.running) {
            this.frame = requestAnimationFrame(this.loop);
        } else {
            this.frame = null;
            this.canvas.remove(); // nothing on screen until the next show
        }
    }

    ember(x, y, color, vx = rand(-20, 20), vy = rand(-10, 30), ttl = rand(0.4, 0.8)) {
        this.embers.push({ x, y, vx, vy, color, life: 0, ttl, r: rand(0.8, 1.6) });
    }

    update(dt) {
        for (const r of this.rockets) {
            r.t += dt;
            const k = easeOut(Math.min(r.t / r.dur, 1));
            r.x = r.sx + (r.tx - r.sx) * k + Math.sin(r.t * 18) * 0.8;
            r.y = r.sy + (r.ty - r.sy) * k;
            // a tail of little golden sparks falling off the rocket
            if (Math.random() < 0.9) {
                this.ember(r.x, r.y, pick(["#ffb347", "#ffd27a", "#fff1c1"]));
            }
            if (r.t >= r.dur) {
                r.done = true;
                this.explode(r.x, r.y, r.kind);
            }
        }
        this.rockets = this.rockets.filter((r) => !r.done);

        for (const s of this.sparks) {
            s.life += dt;
            s.trail.push(s.x, s.y);
            if (s.trail.length > s.trailLen * 2) {
                s.trail.splice(0, 2);
            }
            const drag = Math.pow(s.drag, dt); // air slows the stars down
            s.vx *= drag;
            s.vy = s.vy * drag + GRAVITY * s.fall * dt;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            if (s.crackle && s.life >= s.ttl) {
                // crackle: each star pops into a few white-gold glints
                for (let i = 0; i < 3; i++) {
                    this.ember(s.x, s.y, pick(["#ffffff", "#fff1b8", "#ffd966"]), rand(-70, 70), rand(-70, 70), rand(0.15, 0.35));
                }
            }
        }
        this.sparks = this.sparks.filter((s) => s.life < s.ttl);

        for (const e of this.embers) {
            e.life += dt;
            e.vy += GRAVITY * 0.6 * dt;
            e.x += e.vx * dt;
            e.y += e.vy * dt;
        }
        this.embers = this.embers.filter((e) => e.life < e.ttl);

        for (const f of this.flashes) {
            f.t += dt;
        }
        this.flashes = this.flashes.filter((f) => f.t < 0.35);

        for (const g of this.glitters) {
            g.t += dt;
            if (g.t > g.hold) {
                for (const p of g.parts) {
                    p.vy += GRAVITY * 0.5 * dt;
                    p.tx += p.vx * dt;
                    p.ty += p.vy * dt;
                }
            } else if (g.t > g.form && Math.random() < 0.5) {
                // a little golden dust keeps falling off the letters while they shine
                const p = pick(g.parts);
                this.ember(p.tx, p.ty, p.color, rand(-8, 8), rand(5, 25), rand(0.6, 1.1));
            }
        }
        this.glitters = this.glitters.filter((g) => g.t < g.end);
    }

    draw() {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        // flashes: the short bright puff of light when something bursts
        for (const f of this.flashes) {
            const k = f.t / 0.35;
            this.glow(f.color, f.x, f.y, f.r * (0.5 + k * 0.6), (1 - k) * 0.55);
        }

        // embers: rocket tails, crackle glints and golden dust
        for (const e of this.embers) {
            const left = 1 - e.life / e.ttl;
            ctx.globalAlpha = left;
            ctx.fillStyle = e.color;
            ctx.fillRect(e.x - e.r / 2, e.y - e.r / 2, e.r, e.r);
        }

        // rockets: a bright glowing head
        for (const r of this.rockets) {
            this.glow("#ffb347", r.x, r.y, 9, 1);
        }

        // sparks: a fading trail and a glowing head, twinkling at the end of their life
        for (const s of this.sparks) {
            const left = 1 - s.life / s.ttl;
            const flicker = left < 0.35 ? left / 0.35 * (Math.random() < 0.75 ? 1 : 0.25) : 1;
            const t = s.trail;
            if (t.length >= 4) {
                ctx.globalAlpha = 0.65 * flicker;
                ctx.strokeStyle = s.color;
                ctx.lineWidth = s.w * 0.9;
                ctx.beginPath();
                ctx.moveTo(t[0], t[1]);
                for (let i = 2; i < t.length; i += 2) {
                    ctx.lineTo(t[i], t[i + 1]);
                }
                ctx.lineTo(s.x, s.y);
                ctx.stroke();
            }
            this.glow(s.color, s.x, s.y, s.w * 2.6, flicker);
        }

        // golden years
        for (const g of this.glitters) {
            const fade = g.t > g.hold ? Math.max(0, 1 - (g.t - g.hold) / (g.end - g.hold)) : 1;
            // the shine: a band of light sweeping along the text once it has formed
            const sweep = g.t > g.form ? ((g.t - g.form) / 1.3) * 1.6 - 0.3 : -9;
            for (const p of g.parts) {
                const raw = Math.min(Math.max((g.t - p.delay) / g.form, 0), 1);
                if (raw <= 0) {
                    continue;
                }
                const k = easeOutBack(raw);
                const x = p.sx + (p.tx - p.sx) * k;
                const y = p.sy + (p.ty - p.sy) * k;
                const twinkle = 0.6 + 0.4 * Math.sin(p.tw + g.t * 8);
                const shine = Math.max(0, 1 - Math.abs(p.along - sweep) * 9);
                const alpha = Math.min(1, raw * 1.5) * fade;
                ctx.globalAlpha = alpha * Math.min(1, twinkle + shine);
                ctx.fillStyle = shine > 0.3 ? (this.light ? "#ffc61a" : "#fff6d5") : p.color;
                ctx.beginPath();
                ctx.arc(x, y, p.r * (1 + shine * 0.5), 0, Math.PI * 2);
                ctx.fill();
                if (shine > 0.6) {
                    this.glow("#ffd54a", x, y, p.r * 4, shine * 0.5 * alpha);
                }
                if (p.star && raw >= 1) {
                    // a 4-point star that pulses
                    const s = (3 + 6 * Math.max(0, Math.sin(p.tw + g.t * 5))) * g.unit;
                    ctx.globalAlpha = alpha * 0.9;
                    ctx.strokeStyle = this.light ? "#e3a400" : "#fffbe6";
                    ctx.lineWidth = this.light ? 1.5 : 1.2;
                    ctx.beginPath();
                    ctx.moveTo(x - s, y);
                    ctx.lineTo(x + s, y);
                    ctx.moveTo(x, y - s);
                    ctx.lineTo(x, y + s);
                    ctx.stroke();
                    this.glow("#ffe9a8", x, y, s * 0.9, alpha * 0.8);
                }
            }
        }
        ctx.globalAlpha = 1;
    }
}

export const fireworksEngine = new FireworksEngine();

function readSetting() {
    try {
        const value = browser.localStorage.getItem(STORAGE_KEY);
        return value === null ? inSeason() : value === "true";
    } catch {
        return inSeason();
    }
}

function writeSetting(value) {
    try {
        browser.localStorage.setItem(STORAGE_KEY, String(value));
    } catch {
        // private window: the choice is just not remembered
    }
}

/** The fireworks button in the top bar: on / off (remembered in this browser). */
export class NewYearToggle extends Component {
    static template = "web_new_year.NewYearToggle";
    static props = {};

    setup() {
        this.state = useState({ on: readSetting() });
        onMounted(() => {
            if (this.state.on) {
                fireworksEngine.start();
            }
        });
        onWillUnmount(() => fireworksEngine.stop());
    }

    get title() {
        return this.state.on
            ? _t("Happy New Year %s! Fireworks on (click to turn off)", newYear())
            : _t("New Year fireworks off (click to turn on)");
    }

    toggle() {
        this.state.on = !this.state.on;
        writeSetting(this.state.on);
        if (this.state.on) {
            fireworksEngine.start();
        } else {
            fireworksEngine.stop();
        }
    }
}

registry.category("systray").add("web_new_year.NewYearToggle", { Component: NewYearToggle }, { sequence: 1 });
