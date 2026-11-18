// Odisea Galáctica — tablero de contratos con progresión.
// El jugador resuelve cada contrato; la API resuelve lo mismo con el algoritmo del TPO y eso define las estrellas.
// Ningún algoritmo del TPO corre en el navegador: acá solo hay interacción, animación y sonido.
"use strict";

const $ = (id) => document.getElementById(id);
const SVG_NS = "http://www.w3.org/2000/svg";
const sinAnimacion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* =============================== Utilidades =============================== */

async function api(ruta, opciones = {}) {
    let respuesta;
    try {
        respuesta = await fetch(ruta, opciones);
    } catch (e) {
        throw new Error("No se pudo conectar con el servidor. ¿Está corriendo la aplicación?");
    }
    const texto = await respuesta.text();
    let datos = null;
    try { datos = texto ? JSON.parse(texto) : null; } catch (e) { /* sin JSON */ }
    if (!respuesta.ok) throw new Error((datos && datos.mensaje) || `Error ${respuesta.status}`);
    return datos;
}

const enviarJson = (ruta, cuerpo) => api(ruta, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo)
});

function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
}

function svg(etiqueta, atributos = {}, texto) {
    const el = document.createElementNS(SVG_NS, etiqueta);
    for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v);
    if (texto !== undefined) el.textContent = texto;
    return el;
}

function avisar(mensaje, tipo = "error") {
    const aviso = crear("div", `aviso aviso--${tipo}`, mensaje);
    $("avisos").appendChild(aviso);
    setTimeout(() => aviso.remove(), 6000);
}

const esperar = (ms) => new Promise((r) => setTimeout(r, sinAnimacion ? 0 : ms));
const numero = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 });
const claveRuta = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function leer(clave, porDefecto) {
    try { const v = localStorage.getItem(clave); return v === null ? porDefecto : JSON.parse(v); } catch (e) { return porDefecto; }
}
function guardar(clave, valor) {
    try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (e) { /* sin almacenamiento */ }
}

/* =============================== Sonido (Web Audio, sin archivos) =============================== */

const sonido = (() => {
    let ctx = null, maestro, musica, efectos, eco;
    let activo = leer("odisea.sonido", true);
    let reloj = null, proximo = 0, paso = 0;

    const frecuencia = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
    // La menor – Fa – Do – Sol: progresión ambiental en bucle
    const ACORDES = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    const TIEMPO = 60 / 84 / 2; // corcheas a 84 bpm

    function iniciar() {
        if (ctx) return true;
        const Contexto = window.AudioContext || window.webkitAudioContext;
        if (!Contexto) return false;
        ctx = new Contexto();
        maestro = ctx.createGain();
        maestro.gain.value = activo ? 1 : 0;
        maestro.connect(ctx.destination);
        musica = ctx.createGain();
        musica.gain.value = 0.13;
        musica.connect(maestro);
        efectos = ctx.createGain();
        efectos.gain.value = 0.32;
        efectos.connect(maestro);
        // Eco para el arpegio
        eco = ctx.createDelay();
        eco.delayTime.value = TIEMPO * 3;
        const realimentacion = ctx.createGain();
        realimentacion.gain.value = 0.35;
        eco.connect(realimentacion);
        realimentacion.connect(eco);
        eco.connect(musica);
        return true;
    }

    function nota(midi, inicio, duracion, { tipo = "sine", volumen = 0.3, destino = musica, ataque = 0.02, filtro = null } = {}) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = tipo;
        osc.frequency.value = frecuencia(midi);
        env.gain.setValueAtTime(0, inicio);
        env.gain.linearRampToValueAtTime(volumen, inicio + ataque);
        env.gain.exponentialRampToValueAtTime(0.0001, inicio + duracion);
        let salida = env;
        if (filtro) {
            const f = ctx.createBiquadFilter();
            f.type = "lowpass";
            f.frequency.value = filtro;
            env.connect(f);
            salida = f;
        }
        osc.connect(env);
        salida.connect(destino);
        osc.start(inicio);
        osc.stop(inicio + duracion + 0.05);
        return osc;
    }

    function programar() {
        while (proximo < ctx.currentTime + 0.25) {
            const compas = Math.floor(paso / 8) % ACORDES.length;
            const acorde = ACORDES[compas];
            if (paso % 8 === 0) {
                // Colchón: dos osciladores desafinados por nota, filtrados
                for (const m of acorde) {
                    for (const desafinado of [-6, 6]) {
                        const o = nota(m, proximo, TIEMPO * 8.5, { tipo: "sawtooth", volumen: 0.05, ataque: 0.9, filtro: 900 });
                        o.detune.value = desafinado;
                    }
                }
                nota(acorde[0] - 24, proximo, TIEMPO * 7.5, { tipo: "sine", volumen: 0.32, ataque: 0.05 });
            }
            // Arpegio que sube y baja sobre el acorde, una octava arriba
            const patron = [0, 1, 2, 1, 0, 2, 1, 2];
            const arpegio = nota(acorde[patron[paso % 8]] + 12, proximo, TIEMPO * 1.6, { tipo: "triangle", volumen: 0.09, destino: musica });
            if (paso % 2 === 0) {
                const env = ctx.createGain();
                env.gain.value = 0.5;
                arpegio.connect(env);
                env.connect(eco);
            }
            proximo += TIEMPO;
            paso++;
        }
    }

    function arrancarMusica() {
        if (!ctx || reloj) return;
        proximo = ctx.currentTime + 0.1;
        reloj = setInterval(programar, 60);
    }

    function efecto(fn) {
        if (!activo || !iniciar()) return;
        if (ctx.state === "suspended") ctx.resume();
        fn(ctx.currentTime);
    }

    function barrido(desde, hasta, inicio, duracion, tipo, volumen) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = tipo;
        osc.frequency.setValueAtTime(desde, inicio);
        osc.frequency.exponentialRampToValueAtTime(hasta, inicio + duracion);
        env.gain.setValueAtTime(volumen, inicio);
        env.gain.exponentialRampToValueAtTime(0.0001, inicio + duracion);
        osc.connect(env);
        env.connect(efectos);
        osc.start(inicio);
        osc.stop(inicio + duracion + 0.05);
    }

    return {
        /** Se llama en el primer gesto del usuario (los navegadores no permiten audio antes). */
        desbloquear() {
            if (!iniciar()) return;
            if (ctx.state === "suspended") ctx.resume();
            if (activo) arrancarMusica();
        },
        alternar() {
            activo = !activo;
            guardar("odisea.sonido", activo);
            if (iniciar()) {
                maestro.gain.setTargetAtTime(activo ? 1 : 0, ctx.currentTime, 0.05);
                if (activo) { if (ctx.state === "suspended") ctx.resume(); arrancarMusica(); }
            }
            return activo;
        },
        get activo() { return activo; },
        clic: () => efecto((t) => barrido(900, 600, t, 0.06, "square", 0.12)),
        salto: () => efecto((t) => { barrido(220, 880, t, 0.28, "sine", 0.5); barrido(110, 330, t, 0.3, "triangle", 0.25); }),
        caja: () => efecto((t) => { barrido(240, 120, t, 0.16, "sine", 0.6); barrido(700, 500, t, 0.05, "square", 0.1); }),
        error: () => efecto((t) => { barrido(180, 160, t, 0.1, "square", 0.25); barrido(150, 130, t + 0.13, 0.12, "square", 0.25); }),
        fallo: () => efecto((t) => { barrido(420, 50, t, 0.9, "sawtooth", 0.35); barrido(300, 40, t + 0.1, 0.8, "square", 0.15); }),
        estrella: (i) => efecto((t) => {
            for (const [k, m] of [[0, 84], [1, 88], [2, 91]].slice(0, 1)) nota(m + i * 4, t + k * 0.05, 0.6, { tipo: "triangle", volumen: 0.35, destino: efectos, ataque: 0.005 });
            nota(96 + i * 4, t, 0.35, { tipo: "sine", volumen: 0.18, destino: efectos, ataque: 0.005 });
        }),
        moneda: () => efecto((t) => {
            nota(88, t, 0.12, { tipo: "square", volumen: 0.1, destino: efectos, ataque: 0.004 });
            nota(95, t + 0.07, 0.3, { tipo: "square", volumen: 0.1, destino: efectos, ataque: 0.004 });
        }),
        tic: () => efecto((t) => barrido(1500, 1300, t, 0.035, "square", 0.1)),
        exito: () => efecto((t) => [72, 76, 79, 84].forEach((m, i) => nota(m, t + i * 0.09, 0.4, { tipo: "triangle", volumen: 0.3, destino: efectos, ataque: 0.005 }))),
        despegue: () => efecto((t) => {
            const largo = 1.2;
            const buffer = ctx.createBuffer(1, ctx.sampleRate * largo, ctx.sampleRate);
            const datos = buffer.getChannelData(0);
            for (let i = 0; i < datos.length; i++) datos[i] = Math.random() * 2 - 1;
            const ruido = ctx.createBufferSource();
            ruido.buffer = buffer;
            const filtro = ctx.createBiquadFilter();
            filtro.type = "bandpass";
            filtro.frequency.setValueAtTime(200, t);
            filtro.frequency.exponentialRampToValueAtTime(3000, t + largo);
            const env = ctx.createGain();
            env.gain.setValueAtTime(0.001, t);
            env.gain.exponentialRampToValueAtTime(0.6, t + 0.3);
            env.gain.exponentialRampToValueAtTime(0.0001, t + largo);
            ruido.connect(filtro);
            filtro.connect(env);
            env.connect(efectos);
            ruido.start(t);
            barrido(80, 400, t, largo, "sawtooth", 0.15);
        })
    };
})();

/* =============================== Fondo de estrellas =============================== */

function iniciarEstrellas() {
    const lienzo = $("estrellas");
    const g = lienzo.getContext("2d");
    let puntos = [];
    function ajustar() {
        const escala = window.devicePixelRatio || 1;
        lienzo.width = innerWidth * escala;
        lienzo.height = innerHeight * escala;
        g.setTransform(escala, 0, 0, escala, 0, 0);
        puntos = Array.from({ length: 180 }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, z: 0.3 + Math.random() * 1.3, f: Math.random() * 6.3 }));
    }
    function dibujar(t) {
        g.clearRect(0, 0, innerWidth, innerHeight);
        for (const p of puntos) {
            if (!sinAnimacion) { p.x -= 0.07 * p.z; if (p.x < 0) { p.x = innerWidth; p.y = Math.random() * innerHeight; } }
            g.fillStyle = `rgba(215, 228, 255, ${sinAnimacion ? 0.7 : 0.45 + 0.4 * Math.sin(t / 900 + p.f)})`;
            g.beginPath();
            g.arc(p.x, p.y, p.z, 0, 6.3);
            g.fill();
        }
        if (!sinAnimacion) requestAnimationFrame(dibujar);
    }
    ajustar();
    addEventListener("resize", () => { ajustar(); if (sinAnimacion) dibujar(0); });
    requestAnimationFrame(dibujar);
}

/* =============================== Datos del grafo =============================== */

const datos = {
    grafo: null,
    nombre: new Map(),     // id -> nombre
    idDe: new Map(),       // nombre -> id
    vecinos: new Map(),    // id -> [{ id, costo }]
    distancia: new Map()   // id -> Map(id -> costo mínimo), de Floyd-Warshall
};
const nombre = (id) => datos.nombre.get(id) || id;
const costoRuta = (a, b) => datos.vecinos.get(a).find((v) => v.id === b).costo;

/* =============================== Mapa estelar (planetas) =============================== */

const POSICIONES = {
    SOL: [400, 62], ALPHA: [185, 155], SIRIUS: [615, 155], VEGA: [245, 275],
    KEPLER: [555, 275], ORION: [315, 390], NOVA: [625, 390], CITADEL: [470, 475]
};
// [luz, color, sombra, anillo]
const PLANETAS = {
    SOL: ["#fff7c2", "#ffb52e", "#c24a00"], ALPHA: ["#ffd2b0", "#ff7a3d", "#7a2508"],
    SIRIUS: ["#ecfbff", "#7fd6ff", "#1e4f8f"], VEGA: ["#f1d8ff", "#a46bff", "#3b1680", "#d6b8ff"],
    KEPLER: ["#d9ffd6", "#4fd17a", "#135a33"], ORION: ["#ffd9f0", "#ff6fb8", "#7a1450"],
    NOVA: ["#ffd0cf", "#ff4d5e", "#6e0b1b"], CITADEL: ["#d8fbff", "#3ee6ff", "#0b4b66", "#9ff3ff"]
};
const PALETA_EXTRA = ["#ffe08a", "#8ad1ff", "#c79bff", "#8affb8"];

function posicionDe(id, i, total) {
    if (POSICIONES[id]) return POSICIONES[id];
    const a = (2 * Math.PI * i) / total - Math.PI / 2;
    return [400 + 300 * Math.cos(a), 270 + 210 * Math.sin(a)];
}

function crearMapa(contenedor, { alElegirPlaneta, alElegirCarril } = {}) {
    const { estaciones, rutas } = datos.grafo;
    const pos = new Map(estaciones.map((e, i) => [e.id, posicionDe(e.id, i, estaciones.length)]));
    const lienzo = svg("svg", { viewBox: "0 0 800 540", role: "group", "aria-label": "Mapa estelar" });
    const defs = svg("defs");
    const capas = ["carriles", "costos", "planetas", "nave"].map(() => svg("g"));
    lienzo.append(defs, ...capas);
    const [capaCarriles, capaCostos, capaPlanetas, capaNave] = capas;

    const carriles = new Map();
    const costos = new Map();
    for (const r of rutas) {
        const [x1, y1] = pos.get(r.origen);
        const [x2, y2] = pos.get(r.destino);
        const clave = claveRuta(r.origen, r.destino);
        const linea = svg("line", { class: "carril", x1, y1, x2, y2 });
        capaCarriles.appendChild(linea);
        carriles.set(clave, linea);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        const etiqueta = svg("g", { class: "costo" });
        etiqueta.append(svg("rect", { x: mx - 17, y: my - 12, width: 34, height: 24, rx: 8 }), svg("text", { x: mx, y: my }, r.costoCA));
        capaCostos.appendChild(etiqueta);
        costos.set(clave, etiqueta);
        if (alElegirCarril) {
            const elegir = () => alElegirCarril(r.origen, r.destino);
            const clic = svg("line", { class: "carril-clic", x1, y1, x2, y2, tabindex: 0, role: "button", "aria-label": `Carril ${nombre(r.origen)} – ${nombre(r.destino)}, ${r.costoCA}` });
            clic.addEventListener("click", elegir);
            clic.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); elegir(); } });
            etiqueta.classList.add("costo--clic");
            etiqueta.addEventListener("click", elegir);
            capaCarriles.appendChild(clic);
        }
    }

    const planetas = new Map();
    estaciones.forEach((e, i) => {
        const [x, y] = pos.get(e.id);
        const [luz, color, sombra, anillo] = PLANETAS[e.id] || [ "#fff", PALETA_EXTRA[i % PALETA_EXTRA.length], "#222" ];
        const gradiente = svg("radialGradient", { id: `p-${e.id}`, cx: "35%", cy: "30%", r: "75%" });
        gradiente.append(svg("stop", { offset: "0%", "stop-color": luz }), svg("stop", { offset: "55%", "stop-color": color }), svg("stop", { offset: "100%", "stop-color": sombra }));
        const brillo = svg("radialGradient", { id: `b-${e.id}` });
        brillo.append(svg("stop", { offset: "0%", "stop-color": color, "stop-opacity": "0.8" }), svg("stop", { offset: "100%", "stop-color": color, "stop-opacity": "0" }));
        defs.append(gradiente, brillo);

        const g = svg("g", { class: "planeta", "data-id": e.id });
        g.append(svg("circle", { class: "resplandor", cx: x, cy: y, r: e.id === "SOL" ? 50 : 42, fill: `url(#b-${e.id})` }));
        if (anillo) g.append(svg("ellipse", { class: "anillo", cx: x, cy: y, rx: 38, ry: 11, stroke: anillo, transform: `rotate(-18 ${x} ${y})` }));
        g.append(svg("circle", { class: "cuerpo", cx: x, cy: y, r: e.id === "SOL" ? 28 : 23, fill: `url(#p-${e.id})` }),
            svg("text", { class: "marca", x, y }, ""),
            svg("text", { class: "objetivo-pin", x: x + 24, y: y - 26 }, ""),
            svg("text", { x, y: y + 46 }, e.nombre));
        if (alElegirPlaneta) {
            const elegir = () => { if (g.classList.contains("planeta--clic")) alElegirPlaneta(e.id); };
            g.addEventListener("click", elegir);
            g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); elegir(); } });
        }
        capaPlanetas.appendChild(g);
        planetas.set(e.id, g);
    });

    const marco = crear("div", "mapa");
    marco.appendChild(lienzo);
    contenedor.replaceChildren(marco);

    const nave = svg("g", { class: "nave" });
    nave.append(svg("path", { class: "llama", d: "M-8 -3.5 L-20 0 L-8 3.5 Z" }), svg("path", { class: "casco", d: "M17 0 L-10 -10 L-5 0 L-10 10 Z" }));
    let naveVisible = false;
    const ubicar = ([x, y], angulo = 0) => nave.setAttribute("transform", `translate(${x} ${y - 30}) rotate(${angulo})`);

    return {
        planeta(id, clase, activo) { planetas.get(id)?.classList.toggle(clase, activo); },
        clicable(id, activo) {
            const g = planetas.get(id);
            if (!g) return;
            g.classList.toggle("planeta--clic", activo);
            if (activo) { g.setAttribute("tabindex", "0"); g.setAttribute("role", "button"); g.setAttribute("aria-label", `Ir a ${nombre(id)}`); }
            else { g.removeAttribute("tabindex"); g.removeAttribute("role"); g.removeAttribute("aria-label"); }
        },
        todosNoClicables() { for (const id of planetas.keys()) this.clicable(id, false); },
        marca(id, texto) { planetas.get(id).querySelector(".marca").textContent = texto ?? ""; },
        pin(id, emoji) { planetas.get(id).querySelector(".objetivo-pin").textContent = emoji ?? ""; },
        carril(a, b, clase, activo) {
            const clave = claveRuta(a, b);
            carriles.get(clave)?.classList.toggle(clase, activo);
            if (clase === "carril--usado") costos.get(clave)?.classList.toggle("costo--activo", activo);
        },
        limpiar(clase) {
            for (const [clave, linea] of carriles) { linea.classList.remove(clase); if (clase === "carril--usado") costos.get(clave).classList.remove("costo--activo"); }
        },
        ubicar(id) {
            if (!naveVisible) { capaNave.appendChild(nave); naveVisible = true; }
            nave.classList.remove("nave--averiada");
            ubicar(pos.get(id));
        },
        averiar() { nave.classList.add("nave--averiada"); },
        /** Vuela por la lista de estaciones; la promesa termina al llegar. */
        volar(ids) {
            if (!naveVisible) { capaNave.appendChild(nave); naveVisible = true; }
            nave.classList.remove("nave--averiada");
            const puntos = ids.map((id) => pos.get(id));
            if (sinAnimacion || puntos.length < 2) { ubicar(puntos[puntos.length - 1]); return Promise.resolve(); }
            return new Promise((fin) => {
                let tramo = 0, inicio = null;
                function cuadro(t) {
                    const [x1, y1] = puntos[tramo], [x2, y2] = puntos[tramo + 1];
                    const duracion = Math.max(320, Math.hypot(x2 - x1, y2 - y1) * 2.2);
                    if (inicio === null) inicio = t;
                    const p = Math.min(1, (t - inicio) / duracion);
                    const s = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
                    ubicar([x1 + (x2 - x1) * s, y1 + (y2 - y1) * s], Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI);
                    if (p < 1) return requestAnimationFrame(cuadro);
                    tramo++; inicio = null;
                    if (tramo < puntos.length - 1) requestAnimationFrame(cuadro); else fin();
                }
                requestAnimationFrame(cuadro);
            });
        }
    };
}

/* =============================== Mecánicas de cada contrato =============================== */

/** Viaje de A a B (Dijkstra) o con doble límite (Backtracking). */
function nivelViaje(def) {
    const conLimites = def.tipo === "segura";
    let mapa, camino, gastado, tanque, optimo, rutasValidas, metricas;
    let ocupado = false;

    const actual = () => camino[camino.length - 1];
    const saltos = () => camino.length - 1;
    const disponibles = () => actual() === def.destino ? []
        : datos.vecinos.get(actual()).filter((v) => !camino.includes(v.id)).map((v) => v.id);

    function refrescar() {
        mapa.todosNoClicables();
        mapa.limpiar("carril--disponible");
        mapa.limpiar("carril--usado");
        for (let i = 0; i + 1 < camino.length; i++) mapa.carril(camino[i], camino[i + 1], "carril--usado", true);
        for (const id of datos.nombre.keys()) mapa.planeta(id, "planeta--visitado", camino.includes(id) && id !== def.origen);
        if (!ocupado) {
            for (const id of disponibles()) { mapa.clicable(id, true); mapa.carril(actual(), id, "carril--disponible", true); }
        }
        refrescarHud();
    }

    function solucion() {
        const ids = conLimites ? rutasValidas[0].caminoIds : optimo.caminoIds;
        mapa.limpiar("carril--disponible");
        for (let i = 0; i + 1 < ids.length; i++) mapa.carril(ids[i], ids[i + 1], "carril--solucion", true);
        mapa.volar(ids);
    }

    async function saltar(id) {
        if (ocupado) return;
        ocupado = true;
        const desde = actual();
        camino.push(id);
        gastado += costoRuta(desde, id);
        sonido.salto();
        refrescar();
        await mapa.volar([desde, id]);
        ocupado = false;

        const sinCombustible = gastado > (conLimites ? def.maxCosto : tanque);
        const sinSaltos = conLimites && saltos() > def.maxSaltos;
        if (sinCombustible || sinSaltos) {
            mapa.averiar();
            sonido.fallo();
            await esperar(700);
            return terminar({
                exito: false,
                titulo: sinCombustible ? "¡Tanque vacío!" : "¡Motores recalentados!",
                texto: sinCombustible
                    ? `Gastaste ${gastado} CA y el límite era ${conLimites ? def.maxCosto : tanque}. Probá otra ruta.`
                    : `Hiciste ${saltos()} saltos y los motores aguantan ${def.maxSaltos}.`,
                solucion
            });
        }
        if (id === def.destino) {
            const mejor = conLimites ? rutasValidas[0].costoTotal : optimo.consumoTotal;
            return terminar({
                exito: true,
                eficiencia: mejor / gastado,
                titulo: gastado === mejor ? "¡Ruta perfecta!" : "¡Llegaste!",
                texto: conLimites
                    ? `Había ${rutasValidas.length} rutas que cumplían los dos límites. El backtracking las encontró explorando ${metricas.nodosExploradosConPoda} nodos en lugar de ${metricas.nodosExploradosSinPoda}, gracias a la poda.`
                    : `Dijkstra encontró la ruta más barata expandiendo siempre la estación más cercana, con una cola de prioridad.`,
                comparacion: [["Tu consumo", `${gastado} CA`, "jugador"], [conLimites ? "Mejor ruta válida" : "Dijkstra", `${mejor} CA`, "maquina"]],
                solucion
            });
        }
        refrescar();
    }

    return {
        objetivo: conLimites
            ? `Llevá la nave de ${nombre(def.origen)} a ${nombre(def.destino)} con hasta ${def.maxCosto} CA y ${def.maxSaltos} saltos.`
            : `Llevá la nave de ${nombre(def.origen)} a ${nombre(def.destino)} sin vaciar el tanque.`,
        async preparar() {
            if (conLimites) {
                const r = await api(`/api/navegacion/rutas-seguras?origen=${def.origen}&destino=${def.destino}&maxCosto=${def.maxCosto}&maxSaltos=${def.maxSaltos}`);
                rutasValidas = r.rutasValidas;
                metricas = r.metricasExploracion;
            } else {
                optimo = await api(`/api/navegacion/dijkstra?origen=${def.origen}&destino=${def.destino}`);
                tanque = Math.ceil(optimo.consumoTotal * def.margen);
            }
        },
        montar(escena) {
            camino = [def.origen];
            gastado = 0;
            mapa = crearMapa(escena, { alElegirPlaneta: saltar });
            mapa.planeta(def.destino, "planeta--destino", true);
            mapa.pin(def.destino, "🏁");
            mapa.ubicar(def.origen);
            refrescar();
        },
        indicadores() {
            const limite = conLimites ? def.maxCosto : tanque;
            const resto = Math.max(0, limite - gastado);
            const lista = [{ nombre: "Combustible", valor: `${resto} / ${limite} CA`, barra: resto / limite, bajo: resto / limite < 0.25 }];
            if (conLimites) lista.push({ nombre: "Saltos disponibles", valor: `${Math.max(0, def.maxSaltos - saltos())} / ${def.maxSaltos}`, barra: Math.max(0, def.maxSaltos - saltos()) / def.maxSaltos, bajo: def.maxSaltos - saltos() <= 1 });
            return lista;
        },
        ayuda() {
            if (camino.length === 1) return conLimites
                ? "Cada salto suma su consumo y además gasta un salto. Si te pasás de cualquiera de los dos límites, la nave falla."
                : "Tocá un planeta que brille para saltar. El número de cada carril es lo que consume. Lo directo no siempre es lo más barato.";
            if (disponibles().length === 0) return "Sin salida: deshacé el último salto (↶).";
            return "Seguí saltando. Si te equivocás, podés deshacer.";
        },
        puedeDeshacer: () => !ocupado && camino.length > 1,
        deshacer() {
            const desde = camino.pop();
            gastado -= costoRuta(actual(), desde);
            mapa.ubicar(actual());
            refrescar();
        }
    };
}

/** Elegir cajas para la bodega (Mochila 0/1; también se compara con el Greedy). */
function nivelCarga(def) {
    const COLORES = ["#ff7a3d", "#3ee6ff", "#b49bff", "#5cf29a", "#ffc24f", "#ff6fb8", "#7fd6ff"];
    const ICONOS = { "Cristal de Taquiones": "💎", "Núcleo de Plasma": "🔮", "Aleación de Titanio": "🔩", "Fragmento de Antimateria": "⚛️", "Lingote de Iridio": "🪙", "Celdas de Helio-3": "🔋", "Polvo de Estrella": "✨", "Hielo de Europa": "🧊", "Esporas de Kepler": "🧬", "Chip Cuántico": "💾" };
    const lotes = def.lotes.map(([n, peso, valor], i) => ({ nombre: n, peso, valor, color: COLORES[i % COLORES.length], icono: ICONOS[n] || "📦" }));
    let cargados = [];
    let cajas, casco, boton, contenedorNave;
    let cerrado = false;

    const peso = () => cargados.reduce((s, l) => s + l.peso, 0);
    const valor = () => cargados.reduce((s, l) => s + l.valor, 0);

    function refrescar() {
        const libre = def.capacidad - peso();
        for (const l of lotes) {
            const caja = cajas.get(l.nombre);
            const aBordo = cargados.includes(l);
            caja.style.visibility = aBordo ? "hidden" : "visible";
            caja.disabled = cerrado || l.peso > libre;
        }
        casco.replaceChildren(...cargados.map((l) => {
            const pieza = crear("button", "carga-apilada", `${l.icono} ${l.peso} t`);
            pieza.type = "button";
            pieza.title = `Bajar ${l.nombre}`;
            pieza.style.setProperty("--color-caja", l.color);
            pieza.style.height = `${(l.peso / def.capacidad) * 226}px`;
            pieza.style.border = "0";
            pieza.style.cursor = cerrado ? "default" : "pointer";
            pieza.addEventListener("click", () => { if (cerrado) return; cargados = cargados.filter((x) => x !== l); sonido.clic(); refrescar(); });
            return pieza;
        }));
        boton.disabled = cerrado || cargados.length === 0;
        refrescarHud();
    }

    async function despegar() {
        cerrado = true;
        refrescar();
        sonido.despegue();
        contenedorNave.classList.add("nave-bodega--despegue");
        const cuerpo = { capacidadBodega: def.capacidad, itemsDisponibles: lotes.map(({ nombre: n, peso: p, valor: v }) => ({ nombre: n, peso: p, valor: v })) };
        let optimo, voraz;
        try {
            [optimo, voraz] = await Promise.all([enviarJson("/api/bodega/cargar-optimo", cuerpo), enviarJson("/api/bodega/cargar-greedy", cuerpo)]);
        } catch (e) {
            cerrado = false;
            contenedorNave.classList.remove("nave-bodega--despegue");
            refrescar();
            return avisar(e.message);
        }
        await esperar(1100);
        const mio = valor();
        const mejor = optimo.valorTotalObtenido;
        const leGanoAlVoraz = mio > voraz.valorTotalObtenido;
        terminar({
            exito: true,
            eficiencia: mio / mejor,
            titulo: mio === mejor ? "¡Carga perfecta!" : "¡Despegaste!",
            texto: (leGanoAlVoraz ? "¡Le ganaste al algoritmo voraz! " : "")
                + (voraz.valorTotalObtenido < mejor
                    ? "Llenar primero lo de mejor valor por tonelada no alcanzaba: la programación dinámica prueba cada caja contra cada capacidad."
                    : "Acá elegir por mejor valor por tonelada sí llegaba al óptimo, y la programación dinámica lo confirma."),
            comparacion: [["Tu carga", `${mio} CG`, "jugador"], ["Óptimo (DP)", `${numero(mejor)} CG`, "maquina"], ["Voraz", `${numero(voraz.valorTotalObtenido)} CG`, ""]],
            solucion() {
                contenedorNave.classList.remove("nave-bodega--despegue");
                cargados = optimo.mineralesCargados.map((m) => lotes.find((l) => l.nombre === m.nombre));
                refrescar();
                for (const l of cargados) cajas.get(l.nombre).classList.add("caja--solucion");
            }
        });
    }

    return {
        objetivo: `Cargá el mayor valor posible sin pasarte de ${def.capacidad} toneladas.`,
        montar(escena) {
            const zona = crear("div", "bodega");
            const muelle = crear("div", "muelle");
            cajas = new Map(lotes.map((l) => {
                const caja = crear("button", "caja caja--entrando");
                caja.type = "button";
                caja.style.setProperty("--color-caja", l.color);
                caja.style.setProperty("--alto", `${54 + l.peso * 13}px`);
                caja.setAttribute("aria-label", `${l.nombre}: ${l.peso} toneladas, ${l.valor} créditos`);
                caja.append(crear("span", "caja__icono", l.icono), crear("span", "caja__nombre", l.nombre), crear("span", "caja__datos", `${l.peso} t · ${l.valor} CG`));
                caja.addEventListener("click", () => {
                    if (cerrado || cargados.includes(l)) return;
                    cargados = [...cargados, l];
                    sonido.caja();
                    refrescar();
                });
                muelle.appendChild(caja);
                return [l.nombre, caja];
            }));
            contenedorNave = crear("div", "nave-bodega");
            casco = crear("div", "nave-bodega__casco");
            boton = crear("button", "boton boton--despegar", "Despegar 🚀");
            boton.type = "button";
            boton.addEventListener("click", despegar);
            contenedorNave.append(casco, crear("span", "nave-bodega__limite", `Bodega: ${def.capacidad} t`), boton);
            zona.append(muelle, contenedorNave);
            escena.replaceChildren(zona);
            refrescar();
        },
        indicadores: () => [
            { nombre: "Peso a bordo", valor: `${peso()} / ${def.capacidad} t`, barra: peso() / def.capacidad, ok: peso() === def.capacidad },
            { nombre: "Valor de la carga", valor: `${valor()} CG` }
        ],
        ayuda: () => cargados.length === 0
            ? "Tocá una caja para subirla a la nave; tocala adentro para bajarla. Las que ya no entran se apagan."
            : "Cuando estés conforme, despegá. Ojo: lo que más vale por tonelada no siempre es lo mejor.",
        puedeDeshacer: () => !cerrado && cargados.length > 0,
        deshacer() { cargados.pop(); refrescar(); }
    };
}

/** Tender balizas hasta conectar todas las estaciones (Kruskal). */
function nivelRed() {
    const ids = () => [...datos.nombre.keys()];
    let mapa, elegidos;
    let cerrado = false;

    const costo = () => elegidos.reduce((s, c) => { const [a, b] = c.split("|"); return s + costoRuta(a, b); }, 0);
    function conectados(a, b) {
        const ady = new Map(ids().map((id) => [id, []]));
        for (const c of elegidos) { const [x, y] = c.split("|"); ady.get(x).push(y); ady.get(y).push(x); }
        const visto = new Set([a]);
        const pila = [a];
        while (pila.length) for (const w of ady.get(pila.pop())) if (!visto.has(w)) { visto.add(w); pila.push(w); }
        return visto.has(b);
    }

    function refrescar() {
        mapa.limpiar("carril--usado");
        const unidas = new Set();
        for (const c of elegidos) { const [a, b] = c.split("|"); mapa.carril(a, b, "carril--usado", true); unidas.add(a); unidas.add(b); }
        for (const id of ids()) mapa.planeta(id, "planeta--conectado", unidas.has(id));
        refrescarHud();
    }

    async function elegir(a, b) {
        if (cerrado) return;
        const clave = claveRuta(a, b);
        if (elegidos.includes(clave)) {
            elegidos = elegidos.filter((c) => c !== clave);
            sonido.clic();
            return refrescar();
        }
        if (conectados(a, b)) {
            sonido.error();
            mapa.carril(a, b, "carril--alerta", true);
            ayudaExtra = `${nombre(a)} y ${nombre(b)} ya están comunicadas: esa baliza cerraría un ciclo.`;
            refrescarHud();
            await esperar(600);
            mapa.carril(a, b, "carril--alerta", false);
            return;
        }
        ayudaExtra = null;
        elegidos = [...elegidos, clave];
        sonido.caja();
        refrescar();
        if (elegidos.length === ids().length - 1) {
            cerrado = true;
            let r;
            try {
                r = await api("/api/red/mst?metodo=kruskal");
            } catch (e) {
                cerrado = false;
                return avisar(e.message);
            }
            const mio = costo();
            terminar({
                exito: true,
                eficiencia: r.costoTotalMST / mio,
                titulo: mio === r.costoTotalMST ? "¡Red perfecta!" : "¡Red conectada!",
                texto: "Kruskal ordena los carriles del más barato al más caro y tiende cada uno salvo que cierre un ciclo (lo detecta con Union-Find).",
                comparacion: [["Tu red", `${mio} CA`, "jugador"], ["Kruskal", `${r.costoTotalMST} CA`, "maquina"]],
                solucion() {
                    for (const arista of r.aristasSeleccionadas) mapa.carril(datos.idDe.get(arista.origen), datos.idDe.get(arista.destino), "carril--solucion", true);
                }
            });
        }
    }

    let ayudaExtra = null;
    return {
        objetivo: "Tendé balizas en los carriles hasta comunicar todas las estaciones, gastando lo menos posible.",
        montar(escena) {
            elegidos = [];
            mapa = crearMapa(escena, { alElegirCarril: elegir });
            refrescar();
        },
        indicadores: () => [
            { nombre: "Balizas", valor: `${elegidos.length} / ${ids().length - 1}`, barra: elegidos.length / (ids().length - 1) },
            { nombre: "Costo de la red", valor: `${costo()} CA` }
        ],
        ayuda: () => ayudaExtra || (elegidos.length === 0
            ? `Tocá un carril (la línea o su número) para tender una baliza. Con ${ids().length - 1} balizas bien puestas quedan todas las estaciones comunicadas.`
            : "Tocá una baliza tendida para quitarla."),
        puedeDeshacer: () => !cerrado && elegidos.length > 0,
        deshacer() { elegidos.pop(); ayudaExtra = null; refrescar(); }
    };
}

/** Ordenar las entregas y volver a la base (Branch & Bound). */
function nivelReparto(def) {
    let mapa, orden, gastado;
    let ocupado = false;
    const distancia = (a, b) => datos.distancia.get(a).get(b);
    const ultimo = () => (orden.length ? orden[orden.length - 1] : def.base);

    function refrescar() {
        mapa.todosNoClicables();
        for (const id of def.paradas) {
            const posicion = orden.indexOf(id);
            mapa.marca(id, posicion >= 0 ? String(posicion + 1) : "");
            mapa.pin(id, posicion >= 0 ? "✅" : "📦");
            mapa.planeta(id, "planeta--visitado", posicion >= 0);
            if (!ocupado && posicion < 0) mapa.clicable(id, true);
        }
        refrescarHud();
    }

    async function volarPorCaminoMinimo(desde, hasta) {
        const r = await api(`/api/navegacion/dijkstra?origen=${desde}&destino=${hasta}`);
        for (let i = 0; i + 1 < r.caminoIds.length; i++) mapa.carril(r.caminoIds[i], r.caminoIds[i + 1], "carril--usado", true);
        sonido.salto();
        await mapa.volar(r.caminoIds);
    }

    async function visitar(id) {
        if (ocupado) return;
        ocupado = true;
        const desde = ultimo();
        orden.push(id);
        gastado += distancia(desde, id);
        refrescar();
        try {
            await volarPorCaminoMinimo(desde, id);
            if (orden.length === def.paradas.length) {
                gastado += distancia(id, def.base);
                refrescarHud();
                await volarPorCaminoMinimo(id, def.base);
                const r = await enviarJson(`/api/logistica/reparto-optimo?origen=${def.base}`, def.paradas);
                const m = r.metricas;
                return terminar({
                    exito: true,
                    eficiencia: r.costoMinimoTotal / gastado,
                    titulo: gastado === r.costoMinimoTotal ? "¡Reparto perfecto!" : "¡Entregas completas!",
                    texto: `Branch & Bound probó ${numero(m.nodosGenerados)} de ${numero(m.nodosArbolCompleto)} recorridos posibles: descartó ramas enteras con una cota optimista (${m.podaEfectiva} de poda).`,
                    comparacion: [["Tu recorrido", `${gastado} CA`, "jugador"], ["Branch & Bound", `${r.costoMinimoTotal} CA`, "maquina"]],
                    solucion() {
                        mapa.limpiar("carril--usado");
                        const ids = r.recorridoCompleto.map((n) => datos.idDe.get(n));
                        for (let i = 0; i + 1 < ids.length; i++) mapa.carril(ids[i], ids[i + 1], "carril--solucion", true);
                        r.recorridoOptimo.slice(1, -1).forEach((n, i) => mapa.marca(datos.idDe.get(n), String(i + 1)));
                        mapa.volar(ids);
                    }
                });
            }
        } catch (e) {
            avisar(e.message);
        } finally {
            ocupado = false;
        }
        refrescar();
    }

    return {
        objetivo: `Entregá en las ${def.paradas.length} estaciones marcadas con 📦 y volvé a ${nombre(def.base)} gastando lo menos posible.`,
        montar(escena) {
            orden = [];
            gastado = 0;
            mapa = crearMapa(escena, { alElegirPlaneta: visitar });
            mapa.pin(def.base, "🏠");
            for (const id of def.paradas) mapa.planeta(id, "planeta--parada", true);
            mapa.ubicar(def.base);
            refrescar();
        },
        indicadores: () => [
            { nombre: "Entregas", valor: `${orden.length} / ${def.paradas.length}`, barra: orden.length / def.paradas.length },
            { nombre: "Combustible usado", valor: `${gastado} CA` }
        ],
        ayuda: () => orden.length === 0
            ? "Tocá las estaciones con 📦 en el orden en que querés visitarlas. Entre una y otra la nave toma el camino más barato. Al final vuelve sola a la base."
            : "Elegí la próxima entrega.",
        puedeDeshacer: () => !ocupado && orden.length > 0 && orden.length < def.paradas.length,
        deshacer() {
            const id = orden.pop();
            gastado -= distancia(ultimo(), id);
            mapa.limpiar("carril--usado");
            mapa.ubicar(ultimo());
            refrescar();
        }
    };
}

/* =============================== Jugador y progresión =============================== */

const ESTADO_INICIAL = {
    nivel: 1, xp: 0, monedas: 0, monedasGanadas: 0,
    mejoras: { tanque: 0, bodega: 0, motor: 0, reloj: 0 },
    racha: 0, mejorRacha: 0, completados: 0, perfectos: 0, fallados: 0,
    porTipo: {}, vistos: {}
};
const guardado = leer("odisea.jugador", {});
let jugador = { ...ESTADO_INICIAL, ...guardado, mejoras: { ...ESTADO_INICIAL.mejoras, ...(guardado.mejoras || {}) } };
const guardarJugador = () => guardar("odisea.jugador", jugador);
const xpParaNivel = (n) => 60 + (n - 1) * 45;

const TIPOS = {
    envio: {
        nombre: "Envío urgente", icono: "🚀", color: "#6ff3ff", algoritmo: "Dijkstra", desbloquea: 1, tiempo: 40, monedas: 30, xp: 20,
        pasos: ["Tocá un planeta que brille para saltar hasta él.", "Cada carril gasta el combustible que marca su número.", "Llegá al 🏁 gastando lo menos posible: lo directo no siempre es lo más barato."],
        rival: "Expande siempre la estación más cercana con una cola de prioridad."
    },
    carga: {
        nombre: "Pedido de carga", icono: "📦", color: "#ffc24f", algoritmo: "Mochila 0/1", desbloquea: 1, tiempo: 50, monedas: 40, xp: 25,
        pasos: ["Tocá una caja para subirla a la nave; tocala adentro para bajarla.", "No te pases del peso que aguanta la bodega.", "Juntá el mayor valor posible y despegá."],
        rival: "Con programación dinámica prueba cada caja contra cada capacidad posible."
    },
    segura: {
        nombre: "Ruta segura", icono: "🛡️", color: "#b49bff", algoritmo: "Backtracking", desbloquea: 2, tiempo: 55, monedas: 50, xp: 30,
        pasos: ["Igual que un envío, pero con dos límites a la vez.", "Cada salto gasta combustible y además desgasta los motores.", "Si te pasás de cualquiera de los dos, la nave falla."],
        rival: "Explora rutas y poda las que ya rompen un límite."
    },
    reparto: {
        nombre: "Reparto múltiple", icono: "🧭", color: "#ff7fb0", algoritmo: "Branch & Bound", desbloquea: 3, tiempo: 60, monedas: 60, xp: 35,
        pasos: ["Tocá las estaciones con 📦 en el orden en que querés visitarlas.", "Entre una y otra la nave toma sola el camino más barato.", "Al final vuelve a la base 🏠. Gana el orden más barato."],
        rival: "Descarta ramas enteras de recorridos con una cota optimista."
    },
    red: {
        nombre: "Red de balizas", icono: "📡", color: "#5cf29a", algoritmo: "Kruskal", desbloquea: 4, tiempo: 75, monedas: 80, xp: 45,
        pasos: ["Tocá un carril (la línea o su número) para tender una baliza.", "Tenés que dejar todas las estaciones comunicadas.", "No sirve cerrar ciclos: gastá lo menos posible."],
        rival: "Ordena los carriles de menor a mayor y usa Union-Find para evitar ciclos."
    }
};
const FABRICAS = { envio: nivelViaje, segura: nivelViaje, carga: nivelCarga, red: nivelRed, reparto: nivelReparto };

const MEJORAS = [
    { id: "tanque", nombre: "Tanque reforzado", icono: "⛽", descripcion: "+10 % de combustible en los envíos urgentes.", max: 3, costo: (n) => 90 + n * 90 },
    { id: "bodega", nombre: "Bodega ampliada", icono: "📦", descripcion: "+2 t de capacidad en los pedidos de carga.", max: 3, costo: (n) => 110 + n * 100 },
    { id: "motor", nombre: "Motor de salto", icono: "🔥", descripcion: "+6 % de combustible permitido en las rutas seguras.", max: 3, costo: (n) => 130 + n * 110 },
    { id: "reloj", nombre: "Cronómetro cuántico", icono: "⏱️", descripcion: "+10 segundos en todos los contratos.", max: 3, costo: (n) => 100 + n * 120 }
];

const GRADOS = [
    { id: "perfecto", nombre: "¡PERFECTO!", minimo: 0.9999, estrellas: 3, factor: 1.5 },
    { id: "excelente", nombre: "¡Excelente!", minimo: 0.9, estrellas: 2, factor: 1 },
    { id: "bien", nombre: "Bien hecho", minimo: 0, estrellas: 1, factor: 0.6 }
];

const LOGROS = [
    { icono: "🎉", nombre: "Primer contrato", detalle: "Completá un contrato.", ok: () => jugador.completados >= 1 },
    { icono: "💯", nombre: "Perfeccionista", detalle: "Lográ 5 contratos perfectos.", ok: () => jugador.perfectos >= 5 },
    { icono: "🔥", nombre: "En llamas", detalle: "Hacé una racha de 3 perfectos.", ok: () => jugador.mejorRacha >= 3 },
    { icono: "🪐", nombre: "Explorador", detalle: "Completá los 5 tipos de contrato.", ok: () => Object.keys(TIPOS).every((t) => (jugador.porTipo[t]?.completados || 0) > 0) },
    { icono: "🛠️", nombre: "Mecánico", detalle: "Comprá tu primera mejora.", ok: () => Object.values(jugador.mejoras).some((n) => n > 0) },
    { icono: "⭐", nombre: "Comandante", detalle: "Llegá al nivel 6.", ok: () => jugador.nivel >= 6 },
    { icono: "💰", nombre: "Magnate", detalle: "Ganá 2.000 monedas en total.", ok: () => jugador.monedasGanadas >= 2000 }
];

const tiposDisponibles = () => Object.keys(TIPOS).filter((t) => TIPOS[t].desbloquea <= jugador.nivel);

/* =============================== Generación de contratos =============================== */

const CATALOGO = ["Cristal de Taquiones", "Núcleo de Plasma", "Aleación de Titanio", "Fragmento de Antimateria", "Lingote de Iridio",
    "Celdas de Helio-3", "Polvo de Estrella", "Hielo de Europa", "Esporas de Kepler", "Chip Cuántico"];
const azar = (n) => Math.floor(Math.random() * n);
const unoDe = (lista) => lista[azar(lista.length)];
function mezclar(lista) {
    const copia = [...lista];
    for (let i = copia.length - 1; i > 0; i--) { const j = azar(i + 1); [copia[i], copia[j]] = [copia[j], copia[i]]; }
    return copia;
}

/** Un par origen-destino que no sea vecino directo; en niveles altos, de los más lejanos. */
function parLejano() {
    const ids = [...datos.nombre.keys()];
    const pares = [];
    for (const a of ids) for (const b of ids) {
        if (a !== b && !datos.vecinos.get(a).some((v) => v.id === b)) pares.push([a, b, datos.distancia.get(a).get(b)]);
    }
    if (!pares.length) { const [a, b] = mezclar(ids); return [a, b]; }
    pares.sort((x, y) => y[2] - x[2]);
    const tope = jugador.nivel >= 3 ? Math.max(1, Math.ceil(pares.length / 2)) : pares.length;
    const [a, b] = unoDe(pares.slice(0, tope));
    return [a, b];
}

function generarContrato(tipo) {
    const t = TIPOS[tipo];
    const n = jugador.nivel;
    const ids = [...datos.nombre.keys()];
    const c = {
        id: Math.random().toString(36).slice(2),
        tipo,
        monedas: Math.round(t.monedas * (1 + 0.15 * (n - 1))),
        xp: Math.round(t.xp * (1 + 0.1 * (n - 1))),
        tiempo: t.tiempo + 10 * jugador.mejoras.reloj,
        dificultad: Math.min(3, 1 + Math.floor((n - 1) / 2)),
        def: { tipo: tipo === "envio" ? "viaje" : tipo }
    };
    if (tipo === "envio") {
        const [o, d] = parLejano();
        Object.assign(c.def, { origen: o, destino: d, margen: Math.max(1.08, 1.45 - 0.06 * (n - 1)) + 0.1 * jugador.mejoras.tanque });
        c.resumen = `${nombre(o)} → ${nombre(d)}`;
    } else if (tipo === "segura") {
        const [o, d] = parLejano();
        Object.assign(c.def, { origen: o, destino: d, holgura: 1.18 + 0.06 * jugador.mejoras.motor });
        c.resumen = `${nombre(o)} → ${nombre(d)}`;
    } else if (tipo === "carga") {
        const k = Math.min(7, 3 + Math.ceil(n / 2));
        const lotes = mezclar(CATALOGO).slice(0, k).map((nom) => {
            const peso = 2 + azar(8);
            return [nom, peso, peso * (7 + azar(9)) + azar(6)];
        });
        const total = lotes.reduce((s, l) => s + l[1], 0);
        const capacidad = Math.max(Math.max(...lotes.map((l) => l[1])) + 1, Math.round(total * 0.48)) + 2 * jugador.mejoras.bodega;
        Object.assign(c.def, { capacidad, lotes });
        c.resumen = `${k} minerales · bodega de ${capacidad} t`;
    } else if (tipo === "reparto") {
        const base = unoDe(ids);
        const k = Math.min(ids.length - 1, 5, 2 + Math.ceil(n / 3));
        Object.assign(c.def, { base, paradas: mezclar(ids.filter((id) => id !== base)).slice(0, k) });
        c.resumen = `${k} entregas desde ${nombre(base)}`;
    } else {
        c.resumen = `Comunicar las ${ids.length} estaciones`;
    }
    return c;
}

/** Ajustes que necesitan consultar la API antes de jugar (límites de la ruta segura). */
async function prepararDef(def, tipo) {
    if (tipo !== "segura") return;
    const opt = await api(`/api/navegacion/dijkstra?origen=${def.origen}&destino=${def.destino}`);
    const saltosOpt = opt.caminoIds.length - 1;
    const intentos = [];
    // Primero, un desafío real: menos saltos que la ruta más barata (si existe alguna ruta así).
    if (saltosOpt >= 3) intentos.push({ maxSaltos: saltosOpt - 1, maxCosto: Math.ceil(opt.consumoTotal * def.holgura * 1.2) });
    // Siempre factible: la propia ruta de Dijkstra cumple estos límites.
    intentos.push({ maxSaltos: saltosOpt, maxCosto: Math.ceil(opt.consumoTotal * def.holgura) });
    for (const p of intentos) {
        try {
            const r = await api(`/api/navegacion/rutas-seguras?origen=${def.origen}&destino=${def.destino}&maxCosto=${p.maxCosto}&maxSaltos=${p.maxSaltos}`);
            if (r.rutasValidas && r.rutasValidas.length) { Object.assign(def, p); return; }
        } catch (e) { /* se prueba el siguiente */ }
    }
    Object.assign(def, intentos[intentos.length - 1]);
}

/* =============================== Tablero, hangar y bitácora =============================== */

let contratos = [];

function nuevoContrato(evitar = []) {
    const disponibles = tiposDisponibles();
    const preferidos = disponibles.filter((t) => !evitar.includes(t));
    return generarContrato(unoDe(preferidos.length ? preferidos : disponibles));
}

function llenarTablero() {
    while (contratos.length < 3) contratos.push(nuevoContrato(contratos.map((c) => c.tipo)));
}

function pintarHud() {
    $("hudNivel").textContent = jugador.nivel;
    const necesario = xpParaNivel(jugador.nivel);
    $("hudXp").style.width = `${Math.min(1, jugador.xp / necesario) * 100}%`;
    $("hudXpTexto").textContent = `${jugador.xp} / ${necesario}`;
    $("hudMonedas").textContent = numero(jugador.monedas);
    $("hudRacha").hidden = jugador.racha < 1;
    $("hudRachaTexto").textContent = jugador.racha;
}

function pips(n, max, clase) {
    const caja = crear("span", clase);
    for (let i = 0; i < max; i++) caja.appendChild(crear("i", i < n ? "on" : ""));
    return caja;
}

function dibujarTablero() {
    pintarHud();
    if (!datos.grafo) { $("contratos").replaceChildren(); return; }
    llenarTablero();
    $("contratos").replaceChildren(...contratos.map((c, i) => {
        const t = TIPOS[c.tipo];
        const tarjeta = crear("article", "contrato");
        tarjeta.style.setProperty("--color-tipo", t.color);
        tarjeta.style.animationDelay = `${i * 0.08}s`;

        const cabeza = crear("div", "contrato__cabeza");
        cabeza.append(crear("span", "contrato__icono", t.icono), crear("span", "contrato__tipo", t.nombre), pips(c.dificultad, 3, "contrato__dificultad"));

        const cuerpo = crear("div", "contrato__cuerpo");
        cuerpo.append(crear("p", "contrato__resumen", c.resumen), crear("p", "contrato__rival", `Rival: ${t.algoritmo}`));

        const premios = crear("div", "contrato__premios");
        premios.append(crear("span", "premio premio--moneda", `🪙 ${c.monedas}`), crear("span", "premio premio--xp", `⭐ ${c.xp} XP`), crear("span", "premio premio--tiempo", `⏱️ ${c.tiempo} s`));

        const boton = crear("button", "boton contrato__aceptar", "Aceptar");
        boton.type = "button";
        boton.addEventListener("click", () => aceptarContrato(c));
        tarjeta.append(cabeza, cuerpo, premios, boton);
        return tarjeta;
    }));

    const proximo = Object.entries(TIPOS).filter(([, t]) => t.desbloquea > jugador.nivel).sort((a, b) => a[1].desbloquea - b[1].desbloquea)[0];
    $("proximoDesbloqueo").hidden = !proximo;
    if (proximo) {
        const [, t] = proximo;
        $("proximoDesbloqueo").replaceChildren(crear("span", "proximo__candado", "🔒"),
            crear("span", null, `Nivel ${t.desbloquea} desbloquea `), crear("strong", null, `${t.icono} ${t.nombre}`));
    }
}

function dibujarHangar() {
    pintarHud();
    $("mejoras").replaceChildren(...MEJORAS.map((m) => {
        const nivel = jugador.mejoras[m.id];
        const tope = nivel >= m.max;
        const costo = m.costo(nivel);
        const tarjeta = crear("article", "mejora");
        const texto = crear("div", "mejora__texto");
        texto.append(crear("h3", null, m.nombre), crear("p", null, m.descripcion), pips(nivel, m.max, "mejora__nivel"));
        const boton = crear("button", "boton boton--oro mejora__comprar", tope ? "Máximo" : `🪙 ${numero(costo)}`);
        boton.type = "button";
        boton.disabled = tope || jugador.monedas < costo;
        boton.addEventListener("click", () => {
            if (jugador.monedas < costo || tope) return;
            jugador.monedas -= costo;
            jugador.mejoras[m.id]++;
            guardarJugador();
            sonido.moneda();
            // Los contratos del tablero se regeneran para que reflejen la mejora.
            contratos = [];
            dibujarHangar();
            avisar(`¡${m.nombre} mejorado a nivel ${jugador.mejoras[m.id]}!`, "ok");
        });
        tarjeta.append(crear("span", "mejora__icono", m.icono), texto, boton);
        return tarjeta;
    }));
}

function dibujarBitacora() {
    pintarHud();
    const datosBitacora = [
        ["📜", "Contratos", jugador.completados], ["💯", "Perfectos", jugador.perfectos],
        ["🔥", "Mejor racha", jugador.mejorRacha], ["🪙", "Monedas ganadas", numero(jugador.monedasGanadas)]
    ];
    $("estadisticas").replaceChildren(...datosBitacora.map(([icono, etiqueta, valor]) => {
        const d = crear("div", "estadistica");
        d.append(crear("span", "estadistica__icono", icono), crear("strong", null, String(valor)), crear("small", null, etiqueta));
        return d;
    }));
    $("dominio").replaceChildren(...Object.entries(TIPOS).map(([id, t]) => {
        const r = jugador.porTipo[id] || { completados: 0, perfectos: 0 };
        const bloqueado = t.desbloquea > jugador.nivel;
        const fila = crear("div", "rival-fila" + (bloqueado ? " rival-fila--bloqueado" : ""));
        fila.style.setProperty("--color-tipo", t.color);
        const texto = crear("div");
        texto.append(crear("strong", null, bloqueado ? `🔒 ${t.algoritmo}` : t.algoritmo), crear("small", null, bloqueado ? `Se desbloquea en el nivel ${t.desbloquea}` : `${t.nombre} · ${r.completados} jugados · ${r.perfectos} perfectos`));
        fila.append(crear("span", "rival-fila__icono", t.icono), texto, crear("span", "rival-fila__marcador", bloqueado ? "—" : `${r.perfectos}/${r.completados}`));
        return fila;
    }));
    $("logros").replaceChildren(...LOGROS.map((l) => {
        const ok = l.ok();
        const d = crear("div", "logro" + (ok ? " logro--ok" : ""));
        const texto = crear("div");
        texto.append(crear("strong", null, l.nombre), crear("small", null, l.detalle));
        d.append(crear("span", "logro__icono", ok ? l.icono : "🔒"), texto);
        return d;
    }));
}

const DIBUJAR = { tabContratos: dibujarTablero, tabHangar: dibujarHangar, tabBitacora: dibujarBitacora };
let pestanaActual = "tabContratos";

function abrirPestana(id) {
    pestanaActual = id;
    for (const p of document.querySelectorAll(".pestana")) p.hidden = p.id !== id;
    for (const b of document.querySelectorAll(".navegacion__boton")) {
        if (b.dataset.tab === id) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    }
    DIBUJAR[id]();
}

function mostrarVista(vista) {
    $("vistaPrincipal").hidden = vista !== "principal";
    $("navegacion").hidden = vista !== "principal";
    $("vistaMision").hidden = vista !== "mision";
    document.body.classList.toggle("en-mision", vista === "mision");
    window.scrollTo({ top: 0 });
}

/* =============================== Misión en curso =============================== */

let mision = null;
let subidaPendiente = null;
const ICONOS_HUD = {
    "Combustible": "⛽", "Combustible usado": "⛽", "Saltos disponibles": "🚀", "Peso a bordo": "⚖️",
    "Valor de la carga": "💰", "Balizas": "📡", "Costo de la red": "💠", "Entregas": "📦"
};

function refrescarHud() {
    const controlador = mision?.controlador;
    if (!controlador) return;
    $("indicadores").replaceChildren(...controlador.indicadores().map((d) => {
        const caja = crear("div", "indicador" + (d.bajo ? " indicador--bajo" : "") + (d.ok ? " indicador--ok" : ""));
        caja.appendChild(crear("span", "indicador__icono", ICONOS_HUD[d.nombre] || "✨"));
        const fila = crear("div", "indicador__fila");
        fila.append(crear("span", "indicador__nombre", d.nombre), crear("span", "indicador__valor", d.valor));
        caja.appendChild(fila);
        if (d.barra !== undefined) {
            const barra = crear("div", "indicador__barra");
            const relleno = crear("div", "indicador__relleno");
            relleno.style.width = `${Math.max(0, Math.min(1, d.barra)) * 100}%`;
            barra.appendChild(relleno);
            caja.appendChild(barra);
        }
        return caja;
    }));
    if (!mision.viendoSolucion) $("burbujaTexto").textContent = controlador.ayuda();
    $("btnDeshacer").disabled = mision.terminada || !controlador.puedeDeshacer();
}

function pintarReloj() {
    if (!mision) return;
    const fraccion = Math.max(0, mision.restante / mision.total);
    const largo = 2 * Math.PI * 19;
    const arco = $("relojArco");
    arco.style.strokeDasharray = largo;
    arco.style.strokeDashoffset = largo * (1 - fraccion);
    $("relojTexto").textContent = Math.ceil(Math.max(0, mision.restante));
    $("reloj").classList.toggle("reloj--urgente", mision.restante <= 10);
}

function tic() {
    if (!mision || mision.pausado || mision.terminada) return;
    const antes = Math.ceil(mision.restante);
    mision.restante -= 0.25;
    const ahora = Math.ceil(mision.restante);
    if (ahora !== antes && ahora <= 5 && ahora > 0) sonido.tic();
    pintarReloj();
    if (mision.restante <= 0) {
        sonido.fallo();
        terminar({
            exito: false,
            titulo: "¡Se acabó el tiempo!",
            texto: "El cliente se cansó de esperar. El contrato sigue en el tablero: podés reintentarlo o mejorar el cronómetro en el hangar."
        });
    }
}

async function aceptarContrato(c) {
    sonido.clic();
    if (mision?.reloj) clearInterval(mision.reloj);
    const t = TIPOS[c.tipo];
    const m = { contrato: c, terminada: false, total: c.tiempo, restante: c.tiempo, pausado: true, reloj: null, controlador: null, resultado: null, viendoSolucion: false };
    mision = m;
    mostrarVista("mision");
    $("vistaMision").style.setProperty("--color-tipo", t.color);
    $("misionTipo").textContent = `${t.icono} ${t.nombre}`;
    $("misionNombre").textContent = c.resumen;
    $("misionObjetivo").textContent = "Preparando el contrato…";
    $("indicadores").replaceChildren();
    $("escena").replaceChildren(crear("p", "estado-carga", "Calculando la misión…"));
    $("burbujaTexto").textContent = "La computadora de a bordo está pensando…";
    $("btnDeshacer").disabled = true;
    $("btnOcultarSolucion").hidden = true;
    pintarReloj();
    try {
        const def = JSON.parse(JSON.stringify(c.def));
        await prepararDef(def, c.tipo);
        if (mision !== m) return;
        m.controlador = FABRICAS[c.tipo](def);
        if (m.controlador.preparar) await m.controlador.preparar();
    } catch (e) {
        avisar(e.message);
        if (mision === m) salirDeMision();
        return;
    }
    if (mision !== m) return;
    $("misionObjetivo").textContent = m.controlador.objetivo;
    m.controlador.montar($("escena"));
    refrescarHud();
    m.reloj = setInterval(tic, 250);
    if (!jugador.vistos[c.tipo]) abrirTutorial(); else m.pausado = false;
}

function abrirTutorial() {
    if (!mision) return;
    const t = TIPOS[mision.contrato.tipo];
    mision.pausado = true;
    $("tutorialIcono").textContent = t.icono;
    $("tutorial").style.setProperty("--color-tipo", t.color);
    $("tutorialTitulo").textContent = t.nombre;
    $("tutorialPasos").replaceChildren(...t.pasos.map((p) => crear("li", null, p)));
    $("tutorialRival").replaceChildren("Tu rival: ", crear("strong", null, t.algoritmo), `. ${t.rival}`);
    $("tutorial").hidden = false;
    $("btnEmpezar").focus({ preventScroll: true });
}

function cerrarTutorial() {
    $("tutorial").hidden = true;
    if (!mision) return;
    jugador.vistos[mision.contrato.tipo] = true;
    guardarJugador();
    if (!mision.terminada) mision.pausado = false;
}

/** Los niveles llaman a esta función al terminar (con éxito o no). */
function terminar(r) {
    const m = mision;
    if (!m || m.terminada) return;
    m.terminada = true;
    clearInterval(m.reloj);
    $("btnDeshacer").disabled = true;

    const c = m.contrato;
    const registro = jugador.porTipo[c.tipo] || { completados: 0, perfectos: 0 };
    const botin = { lineas: [], monedas: 0, xp: 5, grado: null, niveles: [] };
    if (r.exito) {
        const e = Math.max(0, Math.min(1, r.eficiencia));
        const grado = GRADOS.find((g) => e >= g.minimo);
        botin.grado = grado;
        jugador.racha = grado.id === "perfecto" ? jugador.racha + 1 : 0;
        jugador.mejorRacha = Math.max(jugador.mejorRacha, jugador.racha);
        const base = Math.round(c.monedas * grado.factor);
        const bonusTiempo = Math.round(c.monedas * 0.5 * (m.restante / m.total));
        const multiplicador = grado.id === "perfecto" ? 1 + 0.25 * Math.min(jugador.racha - 1, 4) : 1;
        botin.lineas.push([`Pago (${grado.nombre.replace(/[¡!]/g, "")})`, base], ["Bonus de velocidad", bonusTiempo]);
        botin.monedas = Math.round((base + bonusTiempo) * multiplicador);
        if (multiplicador > 1) botin.lineas.push([`Racha 🔥 x${multiplicador}`, botin.monedas - base - bonusTiempo]);
        botin.xp = Math.round(c.xp * grado.factor);
        jugador.completados++;
        registro.completados++;
        if (grado.id === "perfecto") { jugador.perfectos++; registro.perfectos++; }
        // El contrato cumplido se reemplaza por uno nuevo.
        const i = contratos.indexOf(c);
        if (i >= 0) contratos.splice(i, 1, nuevoContrato(contratos.map((x) => x.tipo)));
    } else {
        jugador.racha = 0;
        jugador.fallados++;
    }
    jugador.porTipo[c.tipo] = registro;
    jugador.monedas += botin.monedas;
    jugador.monedasGanadas += botin.monedas;
    jugador.xp += botin.xp;
    while (jugador.xp >= xpParaNivel(jugador.nivel)) {
        jugador.xp -= xpParaNivel(jugador.nivel);
        jugador.nivel++;
        botin.niveles.push(jugador.nivel);
    }
    if (botin.niveles.length) subidaPendiente = botin.niveles;
    guardarJugador();
    m.resultado = { ...r, botin };
    pintarHud();
    mostrarResultado();
}

function contarHasta(el, destino, prefijo) {
    if (sinAnimacion || destino === 0) { el.textContent = `${prefijo}${destino}`; return; }
    const inicio = performance.now();
    const paso = (t) => {
        const p = Math.min(1, (t - inicio) / 900);
        el.textContent = `${prefijo}${Math.round(destino * (1 - Math.pow(1 - p, 3)))}`;
        if (p < 1) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
}

function mostrarResultado() {
    const r = mision.resultado;
    const { botin } = r;
    const estrellas = $("resultadoEstrellas");
    $("resultado").classList.toggle("modal--fallo", !r.exito);
    if (r.exito) {
        estrellas.replaceChildren(...[0, 1, 2].map((k) => {
            const s = crear("span", k < botin.grado.estrellas ? "on" : "", "★");
            s.style.animationDelay = `${0.15 + k * 0.28}s`;
            return s;
        }));
        sonido.exito();
        for (let k = 0; k < botin.grado.estrellas; k++) setTimeout(() => sonido.estrella(k), 300 + k * 280);
        setTimeout(() => sonido.moneda(), 1200);
    } else {
        estrellas.replaceChildren(crear("span", "resultado__icono-fallo", "💥"));
    }
    $("resultadoTitulo").textContent = r.exito ? botin.grado.nombre : r.titulo;

    const lista = crear("div", "botin__lineas");
    for (const [etiqueta, valor] of botin.lineas) {
        const fila = crear("div", "botin__linea");
        fila.append(crear("span", null, etiqueta), crear("span", null, `+${valor}`));
        lista.appendChild(fila);
    }
    const total = crear("div", "botin__total");
    const monedas = crear("span", "botin__monedas");
    const xp = crear("span", "botin__xp");
    total.append(monedas, xp);
    $("resultadoBotin").replaceChildren(...(botin.lineas.length ? [lista] : []), total);
    contarHasta(monedas, botin.monedas, "🪙 +");
    contarHasta(xp, botin.xp, "⭐ +");

    $("resultadoComparacion").replaceChildren(...(r.comparacion || []).map(([etiqueta, valor, tipo]) => {
        const d = crear("div", "dato" + (tipo ? ` dato--${tipo}` : ""));
        d.append(crear("small", null, etiqueta), crear("strong", null, valor));
        return d;
    }));
    $("resultadoTexto").textContent = r.texto || `${TIPOS[mision.contrato.tipo].algoritmo}: ${TIPOS[mision.contrato.tipo].rival}`;
    $("btnSolucion").hidden = !r.solucion;
    $("btnReintentar").hidden = r.exito;
    $("resultado").hidden = false;
    $("btnOcultarSolucion").hidden = true;
    $("btnContinuar").focus({ preventScroll: true });
}

function verSolucion() {
    const r = mision.resultado;
    $("resultado").hidden = true;
    $("btnOcultarSolucion").hidden = false;
    mision.viendoSolucion = true;
    $("burbujaTexto").textContent = `Así lo resolvió ${TIPOS[mision.contrato.tipo].algoritmo}.`;
    r.solucion();
    r.solucion = null; // dibujarla una sola vez
}

function salirDeMision() {
    if (mision?.reloj) clearInterval(mision.reloj);
    mision = null;
    $("resultado").hidden = true;
    $("tutorial").hidden = true;
    $("btnOcultarSolucion").hidden = true;
    mostrarVista("principal");
    abrirPestana("tabContratos");
    if (subidaPendiente) mostrarSubida(subidaPendiente);
    subidaPendiente = null;
}

function mostrarSubida(niveles) {
    const final = niveles[niveles.length - 1];
    $("subidaNivel").textContent = final;
    const nuevos = Object.values(TIPOS).filter((t) => niveles.includes(t.desbloquea));
    $("subidaDesbloqueos").replaceChildren(...(nuevos.length
        ? nuevos.map((t) => {
            const d = crear("div", "desbloqueo");
            d.style.setProperty("--color-tipo", t.color);
            d.append(crear("span", "desbloqueo__icono", t.icono), crear("strong", null, `Nuevo contrato: ${t.nombre}`), crear("small", null, `Rival: ${t.algoritmo}`));
            return d;
        })
        : [crear("p", "desbloqueos__texto", "Los contratos ahora pagan más y son más difíciles.")]));
    contratos = [];
    dibujarTablero();
    sonido.exito();
    $("subida").hidden = false;
    $("btnSubidaOk").focus({ preventScroll: true });
}

/* =============================== Inicio =============================== */

async function cargarDatos() {
    const estado = $("estadoCarga");
    estado.hidden = false;
    estado.className = "estado-carga";
    estado.textContent = "Conectando con la base estelar…";
    estado.onclick = null;
    try {
        const [grafo, fw] = await Promise.all([api("/api/grafo"), api("/api/navegacion/todos-contra-todos")]);
        if (!grafo.estaciones.length) throw new Error("La base no tiene estaciones cargadas.");
        datos.grafo = grafo;
        datos.nombre = new Map(grafo.estaciones.map((e) => [e.id, e.nombre]));
        datos.idDe = new Map(grafo.estaciones.map((e) => [e.nombre, e.id]));
        datos.vecinos = new Map(grafo.estaciones.map((e) => [e.id, []]));
        for (const r of grafo.rutas) {
            datos.vecinos.get(r.origen).push({ id: r.destino, costo: r.costoCA });
            datos.vecinos.get(r.destino).push({ id: r.origen, costo: r.costoCA });
        }
        datos.distancia = new Map(fw.estaciones.map((e, i) => [e.id, new Map(fw.estaciones.map((f, j) => [f.id, fw.distancias[i][j] ?? Infinity]))]));
        estado.hidden = true;
    } catch (e) {
        estado.className = "estado-carga estado-carga--error";
        estado.textContent = `No se pudo cargar el mapa: ${e.message} Tocá acá para reintentar.`;
        estado.onclick = cargarDatos;
    }
    if (pestanaActual === "tabContratos") dibujarTablero();
}

function pintarBotonSonido() {
    $("btnSonido").textContent = sonido.activo ? "🔊" : "🔇";
    $("btnSonido").setAttribute("aria-pressed", String(sonido.activo));
}

document.addEventListener("DOMContentLoaded", () => {
    iniciarEstrellas();
    pintarBotonSonido();
    pintarHud();
    const desbloquear = () => { sonido.desbloquear(); removeEventListener("pointerdown", desbloquear); removeEventListener("keydown", desbloquear); };
    addEventListener("pointerdown", desbloquear);
    addEventListener("keydown", desbloquear);

    $("btnSonido").addEventListener("click", () => { sonido.alternar(); pintarBotonSonido(); });
    for (const b of document.querySelectorAll(".navegacion__boton")) {
        b.addEventListener("click", () => { sonido.clic(); abrirPestana(b.dataset.tab); });
    }
    $("btnRenovar").addEventListener("click", () => { sonido.clic(); contratos = []; dibujarTablero(); });
    $("btnAbandonar").addEventListener("click", () => { sonido.clic(); salirDeMision(); });
    $("btnAyuda").addEventListener("click", () => { if (mision?.controlador && !mision.terminada) { sonido.clic(); abrirTutorial(); } });
    $("btnEmpezar").addEventListener("click", () => { sonido.clic(); cerrarTutorial(); });
    $("btnDeshacer").addEventListener("click", () => {
        const c = mision?.controlador;
        if (c && !mision.terminada && c.puedeDeshacer()) { sonido.clic(); c.deshacer(); }
    });
    $("btnReintentar").addEventListener("click", () => aceptarContrato(mision.contrato));
    $("btnContinuar").addEventListener("click", () => { sonido.clic(); salirDeMision(); });
    $("btnSolucion").addEventListener("click", verSolucion);
    $("btnOcultarSolucion").addEventListener("click", () => { mision.viendoSolucion = false; mostrarResultado(); });
    $("btnSubidaOk").addEventListener("click", () => { sonido.clic(); $("subida").hidden = true; });

    let confirmarBorrado = null;
    $("btnBorrar").addEventListener("click", () => {
        if (!confirmarBorrado) {
            $("btnBorrar").textContent = "¿Seguro? Tocá de nuevo";
            confirmarBorrado = setTimeout(() => { $("btnBorrar").textContent = "Borrar progreso"; confirmarBorrado = null; }, 3000);
            return;
        }
        clearTimeout(confirmarBorrado);
        confirmarBorrado = null;
        $("btnBorrar").textContent = "Borrar progreso";
        jugador = JSON.parse(JSON.stringify(ESTADO_INICIAL));
        guardarJugador();
        contratos = [];
        dibujarBitacora();
        avisar("Progreso borrado. ¡A empezar de nuevo!", "ok");
    });

    cargarDatos();
});
