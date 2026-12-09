import * as THREE from "three";

// Colonia Galáctica — granja espacial estilo Hay Day.
// Los envíos, la nave mercante y la red estelar son minijuegos: el jugador los resuelve y la API resuelve lo mismo
// con el algoritmo del TPO; la comparación define el pago.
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

/* =============================== Mapa estelar de los minijuegos =============================== */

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

/* =============================== Mecánicas de los minijuegos =============================== */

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
    const lotes = def.lotes.map(([n, peso, valor], i) => ({ nombre: n, peso, valor, color: COLORES[i % COLORES.length], icono: ICONOS[n] || iconoDeLote(n) || "📦" }));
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
            cargados: cargados.map((l) => l.nombre),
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
function nivelRed(def) {
    const metodo = def.metodo === "prim" ? "prim" : "kruskal";
    const rival = metodo === "prim" ? "Prim" : "Kruskal";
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
                r = await api(`/api/red/mst?metodo=${metodo}`);
            } catch (e) {
                cerrado = false;
                return avisar(e.message);
            }
            const mio = costo();
            terminar({
                exito: true,
                eficiencia: r.costoTotalMST / mio,
                titulo: mio === r.costoTotalMST ? "¡Red perfecta!" : "¡Red conectada!",
                texto: metodo === "prim"
                    ? "Prim arranca en una estación y en cada paso suma el carril más barato que conecta el árbol con una estación nueva (usa una cola de prioridad)."
                    : "Kruskal ordena los carriles del más barato al más caro y tiende cada uno salvo que cierre un ciclo (lo detecta con Union-Find).",
                comparacion: [["Tu red", `${mio} CA`, "jugador"], [rival, `${r.costoTotalMST} CA`, "maquina"]],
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

/* =============================== Azar y preparación de la ruta segura =============================== */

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

/* =============================== Catálogo de la colonia =============================== */

const PRODUCTOS = {
    trigo: { nombre: "Trigo estelar", icono: "🌾", nivel: 1, tiempo: 5, precio: 3, peso: 1, xp: 1, cultivo: true },
    cristal: { nombre: "Cristal de cuarzo", icono: "💎", nivel: 1, tiempo: 10, precio: 6, peso: 2, xp: 2, cultivo: true },
    hongo: { nombre: "Hongo lunar", icono: "🍄", nivel: 2, tiempo: 15, precio: 9, peso: 1, xp: 3, cultivo: true },
    pan: { nombre: "Pan estelar", icono: "🍞", nivel: 1, tiempo: 8, precio: 14, peso: 2, xp: 3, fabrica: "horno", receta: { trigo: 3 } },
    torta: { nombre: "Torta de hongos", icono: "🥧", nivel: 3, tiempo: 12, precio: 30, peso: 3, xp: 6, fabrica: "horno", receta: { trigo: 2, hongo: 2 } },
    lingote: { nombre: "Lingote de cuarzo", icono: "🧱", nivel: 2, tiempo: 12, precio: 20, peso: 4, xp: 5, fabrica: "refineria", receta: { cristal: 2 } },
    joya: { nombre: "Joya estelar", icono: "💍", nivel: 4, tiempo: 20, precio: 48, peso: 1, xp: 9, fabrica: "refineria", receta: { lingote: 1, cristal: 2 } },
    elixir: { nombre: "Elixir lunar", icono: "🧪", nivel: 3, tiempo: 15, precio: 34, peso: 2, xp: 7, fabrica: "laboratorio", receta: { hongo: 2, cristal: 1 } }
};
const FABRICAS = {
    horno: { nombre: "Horno solar", nivel: 1 },
    refineria: { nombre: "Refinería", nivel: 2 },
    laboratorio: { nombre: "Laboratorio", nivel: 3 }
};
const MINIJUEGOS = {
    envio: { nombre: "Envío", icono: "🚀", algoritmo: "Dijkstra", nivel: 1 },
    carga: { nombre: "Nave mercante", icono: "🛸", algoritmo: "Mochila 0/1", nivel: 2 },
    segura: { nombre: "Envío frágil", icono: "🛡️", algoritmo: "Backtracking", nivel: 3 },
    reparto: { nombre: "Crucero de reparto", icono: "🧭", algoritmo: "Branch & Bound", nivel: 4 },
    red: { nombre: "Red estelar", icono: "📡", algoritmo: "Prim / Kruskal", nivel: 5 }
};
const GRADOS = [
    { id: "perfecto", nombre: "¡PERFECTO!", minimo: 0.9999, estrellas: 3, factor: 1.5 },
    { id: "excelente", nombre: "¡Excelente!", minimo: 0.9, estrellas: 2, factor: 1.15 },
    { id: "bien", nombre: "Bien hecho", minimo: 0, estrellas: 1, factor: 0.8 }
];
const BASE = "SOL";
const PARCELAS = 6;
const ESPERA_MERCANTE = 90 * 1000;
const ESPERA_RED = 30 * 1000;
const xpParaNivel = (n) => 10 + (n - 1) * 10;
const iconoDeLote = (texto) => Object.values(PRODUCTOS).find((p) => texto.startsWith(p.nombre))?.icono;

/* =============================== Estado del jugador =============================== */

const ahora = () => Date.now();
const estadoInicial = () => ({
    nivel: 1, xp: 0, monedas: 40, capacidad: 40,
    inventario: { trigo: 6, cristal: 2 },
    parcelas: Array.from({ length: PARCELAS }, () => null),
    fabricas: {}, pedidos: [], mercante: ahora() + 45 * 1000, red: 0,
    stats: { pedidos: 0, perfectos: 0 }
});
let jugador = { ...estadoInicial(), ...leer("colonia.jugador", {}) };
if (!Array.isArray(jugador.parcelas) || jugador.parcelas.length !== PARCELAS) jugador.parcelas = estadoInicial().parcelas;
const guardarJugador = () => guardar("colonia.jugador", jugador);

const cantidad = (id) => jugador.inventario[id] || 0;
const ocupado = () => Object.values(jugador.inventario).reduce((s, n) => s + n, 0);
const libre = () => jugador.capacidad - ocupado();
const tiene = (receta) => Object.entries(receta).every(([id, n]) => cantidad(id) >= n);
function agregar(id, n = 1) { jugador.inventario[id] = cantidad(id) + n; }
function quitar(receta) { for (const [id, n] of Object.entries(receta)) jugador.inventario[id] = cantidad(id) - n; }
const progreso = (inicio, segundos) => Math.min(1, (ahora() - inicio) / (segundos * 1000));
const restante = (inicio, segundos) => Math.max(0, Math.ceil((inicio + segundos * 1000 - ahora()) / 1000));
function reloj(seg) { const m = Math.floor(seg / 60), s = seg % 60; return m ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`; }
const desbloqueado = (cosa) => cosa.nivel <= jugador.nivel;

/* =============================== Pedidos =============================== */

const tiposPedido = () => ["envio", "segura", "reparto"].filter((t) => jugador.nivel >= MINIJUEGOS[t].nivel);
function generarPedido(tipoForzado) {
    const n = jugador.nivel;
    const tipo = tipoForzado || unoDe(tiposPedido());
    const disponibles = Object.keys(PRODUCTOS).filter((p) => desbloqueado(PRODUCTOS[p]));
    const variedad = tipo === "reparto" ? Math.min(3, disponibles.length) : 1 + azar(Math.min(3, 1 + Math.floor(n / 2)));
    const items = {};
    for (const p of mezclar(disponibles).slice(0, variedad)) items[p] = 1 + azar(PRODUCTOS[p].cultivo ? 4 : 2);
    const valor = Object.entries(items).reduce((s, [p, q]) => s + PRODUCTOS[p].precio * q, 0);
    const xp = Object.entries(items).reduce((s, [p, q]) => s + PRODUCTOS[p].xp * q, 0);
    const estaciones = [...datos.nombre.keys()].filter((id) => id !== BASE);
    const lejanas = estaciones.filter((id) => !datos.vecinos.get(BASE).some((v) => v.id === id));
    const pedido = { id: Math.random().toString(36).slice(2), tipo, items, monedas: Math.round(valor * 1.5 + 6), xp: Math.round(xp * 1.6 + 3) };
    if (tipo === "reparto") {
        pedido.paradas = mezclar(estaciones).slice(0, 3);
        pedido.monedas = Math.round(pedido.monedas * 1.4);
        pedido.xp = Math.round(pedido.xp * 1.4);
    } else {
        pedido.destino = unoDe(lejanas.length ? lejanas : estaciones);
    }
    return pedido;
}
function llenarPedidos() {
    // Primero un pedido de cada minijuego desbloqueado que falte en el tablero; después, al azar.
    for (const t of tiposPedido()) {
        if (jugador.pedidos.some((p) => p.tipo === t)) continue;
        if (jugador.pedidos.length >= 3) {
            // Tablero lleno: se reemplaza un pedido de un tipo repetido.
            const i = jugador.pedidos.findIndex((p) => jugador.pedidos.filter((q) => q.tipo === p.tipo).length > 1);
            if (i < 0) break;
            jugador.pedidos.splice(i, 1);
        }
        jugador.pedidos.push(generarPedido(t));
    }
    while (jugador.pedidos.length < 3) jugador.pedidos.push(generarPedido());
}
const pedidoListo = (p) => tiene(p.items);

/* =============================== Granja 3D =============================== */

const TIERRA = "#9a6234";
function crearGranja() {
    const lienzo = $("lienzo");
    const renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    const escena = new THREE.Scene();
    {   // Cielo: degradé violeta con estrellas, dibujado en un canvas
        const c = document.createElement("canvas");
        c.width = 32; c.height = 512;
        const g = c.getContext("2d");
        const d = g.createLinearGradient(0, 0, 0, 512);
        d.addColorStop(0, "#1b0f52"); d.addColorStop(0.55, "#4a2a9e"); d.addColorStop(1, "#e98ad6");
        g.fillStyle = d; g.fillRect(0, 0, 32, 512);
        const cielo = new THREE.CanvasTexture(c);
        cielo.colorSpace = THREE.SRGBColorSpace;
        escena.background = cielo;
    }
    const camara = new THREE.PerspectiveCamera(30, 1, 1, 2000);
    escena.add(new THREE.HemisphereLight("#e4ecff", "#7a5233", 1.25));
    const sol = new THREE.DirectionalLight("#fff0d4", 2.4);
    sol.position.set(-45, 80, 35);
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    Object.assign(sol.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 10, far: 220 });
    sol.shadow.bias = -0.0004;
    sol.shadow.normalBias = 0.03;
    escena.add(sol);

    const materiales = new Map();
    const mat = (color, extra = {}) => {
        const clave = color + JSON.stringify(extra);
        if (!materiales.has(clave)) materiales.set(clave, new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, flatShading: true, ...extra }));
        return materiales.get(clave);
    };
    function malla(geo, color, { x = 0, y = 0, z = 0, extra = {}, sombra = true } = {}) {
        const m = new THREE.Mesh(geo, typeof color === "string" ? mat(color, extra) : color);
        m.position.set(x, y, z);
        m.castShadow = sombra;
        m.receiveShadow = true;
        return m;
    }
    const grupo = (x = 0, y = 0, z = 0, ...hijos) => { const g = new THREE.Group(); g.position.set(x, y, z); g.add(...hijos); return g; };
    /** Abolla los vértices sin abrir grietas (el desplazamiento depende solo de la posición). */
    function abollar(geo, fuerza = 0.15) {
        const p = geo.attributes.position, v = new THREE.Vector3();
        for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i);
            const n = Math.sin(v.x * 1.7 + v.z * 0.8) * Math.cos(v.y * 1.3 - v.x * 0.6) * fuerza;
            p.setXYZ(i, v.x * (1 + n), v.y * (1 + n * 0.5), v.z * (1 + n));
        }
        geo.computeVertexNormals();
        return geo;
    }
    function texturaCanvas(ancho, alto, dibujar) {
        const c = document.createElement("canvas");
        c.width = ancho; c.height = alto;
        dibujar(c.getContext("2d"), ancho, alto);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
    }
    function insignia(emoji, { fondo = "#ffffff", escala = 4.2 } = {}) {
        const tex = texturaCanvas(128, 150, (g) => {
            g.fillStyle = fondo; g.strokeStyle = "#5a3412"; g.lineWidth = 8;
            g.beginPath(); g.arc(64, 62, 52, 0, Math.PI * 2); g.fill(); g.stroke();
            g.beginPath(); g.moveTo(50, 110); g.lineTo(64, 140); g.lineTo(78, 110); g.fill();
            g.font = "64px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(emoji, 64, 68);
        });
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
        s.scale.set(escala, escala * 150 / 128, 1);
        s.renderOrder = 10;
        return s;
    }
    function cartel(texto) {
        const tam = 40;
        const medir = document.createElement("canvas").getContext("2d");
        medir.font = `${tam}px "Lilita One", sans-serif`;
        const ancho = Math.ceil(medir.measureText(texto).width + 50), alto = 70;
        const tex = texturaCanvas(ancho, alto, (g) => {
            g.fillStyle = "#fff1d0"; g.strokeStyle = "#5a3412"; g.lineWidth = 6;
            g.beginPath(); g.roundRect(4, 4, ancho - 8, alto - 8, 18); g.fill(); g.stroke();
            g.font = `${tam}px "Lilita One", sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
            g.fillStyle = "#5a3412"; g.fillText(texto, ancho / 2, alto / 2 + 2);
        });
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
        s.scale.set(2.2 * ancho / alto, 2.2, 1);
        s.renderOrder = 9;
        return s;
    }

    /* ---------- Fondo espacial: estrellas, planetas lejanos, rocas flotando ---------- */
    {
        const n = 1500, pos = new Float32Array(n * 3), v = new THREE.Vector3();
        for (let i = 0; i < n; i++) { v.randomDirection().multiplyScalar(600 + Math.random() * 300); if (v.y < -150) v.y *= -1; pos.set([v.x, v.y, v.z], i * 3); }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        escena.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: "#ffffff", size: 2.2, sizeAttenuation: false })));
        const lejanos = [["#ff9b5a", -260, 120, -380, 46, "#ffd7a8"], ["#6fd8ff", 340, 60, -300, 26, null], ["#b78bff", 120, 190, -520, 60, "#ffe28a"]];
        for (const [color, x, y, z, r, anillo] of lejanos) {
            const p = malla(new THREE.IcosahedronGeometry(r, 2), color, { x, y, z, sombra: false, extra: { emissive: color, emissiveIntensity: 0.25 } });
            if (anillo) {
                const aro = malla(new THREE.TorusGeometry(r * 1.7, r * 0.12, 4, 48), anillo, { sombra: false, extra: { emissive: anillo, emissiveIntensity: 0.3 } });
                aro.rotation.x = Math.PI / 2.4; aro.scale.z = 0.3;
                p.add(aro);
            }
            escena.add(p);
        }
    }
    const rocasFlotantes = [];
    for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.3;
        const r = malla(abollar(new THREE.DodecahedronGeometry(1.5 + Math.random() * 2.5, 0), 0.2), unoDe(["#8b6bd6", "#a87a55", "#6c5a9e"]),
            { x: Math.cos(a) * (62 + Math.random() * 15), y: -8 - Math.random() * 18, z: Math.sin(a) * (62 + Math.random() * 15) });
        r.userData.fase = Math.random() * 6;
        escena.add(r);
        rocasFlotantes.push(r);
    }

    /* ---------- Isla (asteroide) ---------- */
    const isla = new THREE.Group();
    escena.add(isla);
    const pasto = malla(new THREE.CylinderGeometry(44, 43, 2.4, 30), "#82d45d", { y: -1.2 });
    pasto.castShadow = false;
    const tierra = malla(new THREE.CylinderGeometry(43, 39, 5, 30), "#b8794a", { y: -4.6 });
    const roca = malla(abollar(new THREE.ConeGeometry(39, 34, 14, 5), 0.12), "#8b5f8f", { y: -24 });
    roca.rotation.x = Math.PI;
    isla.add(pasto, tierra, roca);
    for (let i = 0; i < 26; i++) {   // manchas de pasto más claro y florcitas
        const a = Math.random() * Math.PI * 2, d = 8 + Math.random() * 32;
        const mancha = malla(new THREE.CylinderGeometry(1.5 + Math.random() * 2.5, 1.5 + Math.random() * 2.5, 0.12, 9), "#98e06e", { x: Math.cos(a) * d, y: 0.02, z: Math.sin(a) * d, sombra: false });
        isla.add(mancha);
    }
    for (let i = 0; i < 6; i++) {   // cristales colgando debajo del asteroide
        const c = malla(new THREE.OctahedronGeometry(2.2, 0), "#7fe3ff", { x: (Math.random() - 0.5) * 40, y: -14 - Math.random() * 12, z: (Math.random() - 0.5) * 40, extra: { emissive: "#36a9e0", emissiveIntensity: 0.5 } });
        c.scale.y = 2.2;
        isla.add(c);
    }
    // Caminos de arena
    const camino = (x, z, ancho, largo, rot = 0) => { const m = malla(new THREE.BoxGeometry(ancho, 0.16, largo), "#f0d9a4", { x, y: 0.05, z, sombra: false }); m.rotation.y = rot; isla.add(m); };
    camino(2, 0, 4.5, 64);
    camino(0, -6, 60, 4.5);

    /* ---------- Objetos clicables ---------- */
    const clicables = [];
    const objetos = new Map();   // id -> { grupo, nombre, accion, tope, burbuja }
    function registrar(id, nombre, grupoObj, tope, accion) {
        grupoObj.traverse((o) => { if (o.isMesh) { o.userData.id = id; clicables.push(o); } });
        objetos.set(id, { id, nombre, grupo: grupoObj, tope, accion, burbuja: null });
    }

    /* ---------- Decoración ---------- */
    function arbol(x, z, color) {
        const g = grupo(x, 0, z,
            malla(new THREE.CylinderGeometry(0.35, 0.5, 2.6, 6), "#8a5a35", { y: 1.3 }),
            malla(abollar(new THREE.IcosahedronGeometry(1.9, 0), 0.1), color, { y: 3.6 }),
            malla(abollar(new THREE.IcosahedronGeometry(1.3, 0), 0.1), color, { x: 0.9, y: 4.6, z: 0.3 }));
        g.rotation.y = Math.random() * 6;
        g.scale.setScalar(0.85 + Math.random() * 0.4);
        isla.add(g);
    }
    const zonasLibres = (x, z) => !(Math.abs(x - 2) < 5 || Math.abs(z + 6) < 5) && Math.hypot(x, z) < 39;
    const COLORES_ARBOL = ["#ff8fd0", "#6fe0c8", "#ffd25a", "#9be86a", "#b88cff"];
    for (let i = 0, puestos = 0; i < 400 && puestos < 26; i++) {
        const a = Math.random() * Math.PI * 2, d = 31 + Math.random() * 8;
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        if (zonasLibres(x, z)) { arbol(x, z, unoDe(COLORES_ARBOL)); puestos++; }
    }
    for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2, d = 20 + Math.random() * 20;
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        if (!zonasLibres(x, z)) continue;
        const r = malla(abollar(new THREE.DodecahedronGeometry(0.8 + Math.random(), 0), 0.15), "#b6a5d6", { x, y: 0.4, z });
        isla.add(r);
        if (i % 3 === 0) {
            const c = malla(new THREE.OctahedronGeometry(0.7, 0), "#ff9be0", { x: x + 1, y: 1, z, extra: { emissive: "#ff6fd8", emissiveIntensity: 0.5 } });
            c.scale.y = 2;
            isla.add(c);
        }
    }

    /* ---------- Parcelas y cultivos ---------- */
    const parcelas = [];
    const POS_PARCELAS = [[-22, 8], [-15, 8], [-8, 8], [-22, 15], [-15, 15], [-8, 15]];
    // Cerquita alrededor del campo
    for (let x = -26; x <= -4; x += 2.2) for (const z of [4.2, 18.8]) isla.add(malla(new THREE.BoxGeometry(0.35, 1.3, 0.35), "#d9a066", { x, y: 0.65, z }));
    for (const z of [4.2, 18.8]) isla.add(malla(new THREE.BoxGeometry(22.4, 0.25, 0.2), "#e8b47a", { x: -15, y: 1, z }));
    POS_PARCELAS.forEach(([x, z], i) => {
        const g = grupo(x, 0, z, malla(new THREE.BoxGeometry(6, 0.5, 6), TIERRA, { y: 0.25 }));
        for (let k = -1; k <= 1; k++) g.add(malla(new THREE.BoxGeometry(5.4, 0.12, 0.9), "#7a4a24", { y: 0.52, z: k * 1.8, sombra: false }));
        const cultivo = new THREE.Group();
        cultivo.position.y = 0.5;
        g.add(cultivo);
        isla.add(g);
        parcelas.push({ grupo: g, cultivo, modelo: null, tipo: null });
        registrar(`parcela-${i}`, `Parcela ${i + 1}`, g, 4, () => accionParcela(i));
    });
    function modeloCultivo(tipo) {
        const g = new THREE.Group();
        if (tipo === "trigo") {
            for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
                const t = grupo(i * 1.7 + (Math.random() - 0.5) * 0.4, 0, j * 1.7 + (Math.random() - 0.5) * 0.4,
                    malla(new THREE.CylinderGeometry(0.09, 0.12, 1.8, 5), "#7cc04a", { y: 0.9 }),
                    malla(new THREE.CylinderGeometry(0.28, 0.12, 0.9, 6), "#ffd23f", { y: 2.1, extra: { emissive: "#ffb000", emissiveIntensity: 0.15 } }));
                t.rotation.z = (Math.random() - 0.5) * 0.25;
                g.add(t);
            }
        } else if (tipo === "cristal") {
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                const c = malla(new THREE.OctahedronGeometry(0.6, 0), i % 2 ? "#6fd8ff" : "#a8f0ff", { x: Math.cos(a) * 1.5, y: 1, z: Math.sin(a) * 1.5, extra: { emissive: "#2a8fd0", emissiveIntensity: 0.45, roughness: 0.3 } });
                c.scale.y = 2.2;
                c.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * 3, (Math.random() - 0.5) * 0.5);
                g.add(c);
            }
            const centro = malla(new THREE.OctahedronGeometry(0.8, 0), "#c9f6ff", { y: 1.5, extra: { emissive: "#2a8fd0", emissiveIntensity: 0.5, roughness: 0.3 } });
            centro.scale.y = 2.3;
            g.add(centro);
        } else {
            for (const [x, z, s] of [[-1.3, -1.2, 1], [1.4, -0.8, 0.8], [-0.6, 1.4, 0.9], [1.2, 1.5, 1.1]]) {
                const h = grupo(x, 0, z,
                    malla(new THREE.CylinderGeometry(0.3, 0.38, 1, 7), "#fff1d6", { y: 0.5 }),
                    malla(new THREE.SphereGeometry(0.95, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2), "#ff6fa8", { y: 0.95 }));
                for (const [dx, dz] of [[0.4, 0.2], [-0.3, 0.45], [0.05, -0.5]]) h.add(malla(new THREE.SphereGeometry(0.14, 6, 4), "#ffffff", { x: dx, y: 1.55, z: dz, sombra: false }));
                h.scale.setScalar(s);
                g.add(h);
            }
        }
        return g;
    }

    /* ---------- Edificios ---------- */
    function granero() {
        const g = grupo(-22, 0, -16,
            malla(new THREE.BoxGeometry(10, 6.5, 8), "#e2453c", { y: 3.25 }),
            malla(new THREE.BoxGeometry(10.4, 0.5, 8.4), "#ffffff", { y: 0.25 }),
            malla(new THREE.BoxGeometry(3.4, 4, 0.3), "#ffffff", { y: 2, z: 4.05 }),
            malla(new THREE.BoxGeometry(3, 3.6, 0.32), "#a8322b", { y: 2, z: 4.1 }));
        const techo = malla(new THREE.CylinderGeometry(5.3, 5.3, 10.6, 10, 1, false, 0, Math.PI), "#8e2a24", { y: 6.5 });
        techo.rotation.z = Math.PI / 2;   // medio cilindro acostado: techo curvo de granero
        g.add(techo);
        for (const r of [0.78, -0.78]) { const cruz = malla(new THREE.BoxGeometry(0.35, 4.6, 0.12), "#ffffff", { y: 2, z: 4.3 }); cruz.rotation.z = r; g.add(cruz); }
        const antena = grupo(3, 11, 0, malla(new THREE.CylinderGeometry(0.12, 0.12, 2.2, 5), "#cfd6ff", { y: -1 }), malla(new THREE.SphereGeometry(0.4, 8, 6), "#ffd23f", { extra: { emissive: "#ffb000", emissiveIntensity: 0.8 } }));
        g.add(antena);
        g.rotation.y = Math.PI / 4 - 0.15;   // la puerta mira a la cámara
        isla.add(g);
        registrar("granero", "Granero", g, 13, abrirGranero);
    }
    function tablero() {
        const g = grupo(10, 0, 9,
            malla(new THREE.CylinderGeometry(0.3, 0.3, 5, 6), "#8a5a35", { x: -3, y: 2.5 }),
            malla(new THREE.CylinderGeometry(0.3, 0.3, 5, 6), "#8a5a35", { x: 3, y: 2.5 }),
            malla(new THREE.BoxGeometry(7.2, 4, 0.5), "#c98a4b", { y: 3.2 }),
            malla(new THREE.BoxGeometry(6.4, 3.3, 0.55), "#e8b47a", { y: 3.2 }));
        // Techito a dos aguas
        for (const lado of [-1, 1]) {
            const ala = malla(new THREE.BoxGeometry(8.2, 0.35, 1.3), "#c0503a", { y: 5.75, z: lado * 0.5 });
            ala.rotation.x = lado * 0.5;
            g.add(ala);
        }
        [-2, 0, 2].forEach((x, i) => {
            g.add(malla(new THREE.BoxGeometry(1.5, 1.8, 0.1), "#fff8e8", { x, y: 3.1 + (i % 2) * 0.3, z: 0.32, sombra: false }));
            g.add(malla(new THREE.SphereGeometry(0.15, 6, 4), "#e2453c", { x, y: 3.9 + (i % 2) * 0.3, z: 0.4, sombra: false }));
        });
        g.rotation.y = Math.PI / 4;   // de frente a la cámara
        isla.add(g);
        registrar("tablero", "Tablero de pedidos", g, 8, abrirPedidos);
    }
    const cohete = new THREE.Group();
    const llamaCohete = malla(new THREE.ConeGeometry(0.9, 3, 8), "#ffb21f", { y: -1, extra: { emissive: "#ff8a00", emissiveIntensity: 1 }, sombra: false });
    function plataforma() {
        const g = grupo(22, 0, -12,
            malla(new THREE.CylinderGeometry(6, 6.6, 0.9, 18), "#c9cfe8", { y: 0.45 }),
            malla(new THREE.TorusGeometry(4.6, 0.25, 4, 30), "#ffd23f", { y: 0.95, sombra: false }));
        g.children[1].rotation.x = Math.PI / 2;
        cohete.add(
            malla(new THREE.CylinderGeometry(1.2, 1.5, 6, 12), "#f6f7ff", { y: 4 }),
            malla(new THREE.ConeGeometry(1.2, 2.6, 12), "#e2453c", { y: 8.3 }),
            malla(new THREE.CylinderGeometry(0.55, 0.55, 0.3, 12), "#6fd8ff", { y: 5.2, z: 1.15, extra: { emissive: "#2a8fd0", emissiveIntensity: 0.6 } }));
        cohete.children[2].rotation.x = Math.PI / 2;
        for (let i = 0; i < 3; i++) {
            const a = (i / 3) * Math.PI * 2;
            const aleta = malla(new THREE.BoxGeometry(0.25, 2.4, 1.6), "#e2453c", { x: Math.cos(a) * 1.5, y: 2, z: Math.sin(a) * 1.5 });
            aleta.rotation.y = -a;
            cohete.add(aleta);
        }
        llamaCohete.rotation.x = Math.PI;
        llamaCohete.visible = false;
        cohete.add(llamaCohete);
        cohete.position.y = 0.9;
        g.add(cohete);
        isla.add(g);
        registrar("plataforma", "Plataforma de cohetes", g, 12, abrirPedidos);
    }
    function horno(x, z) {
        const g = grupo(x, 0, z,
            malla(new THREE.CylinderGeometry(3.6, 4, 3, 12), "#e07a3c", { y: 1.5 }),
            malla(new THREE.SphereGeometry(3.6, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2), "#f3a35b", { y: 3 }),
            malla(new THREE.CylinderGeometry(0.7, 0.8, 3.4, 8), "#7a4a3a", { x: 2, y: 5.5, z: -1 }),
            malla(new THREE.BoxGeometry(2, 2, 0.4), "#4a2a1a", { y: 1.2, z: 3.8 }),
            malla(new THREE.SphereGeometry(0.8, 8, 6), "#ffd23f", { y: 6.7, extra: { emissive: "#ffb000", emissiveIntensity: 0.9 } }));
        g.userData.chimenea = new THREE.Vector3(2, 7.4, -1);
        return g;
    }
    function refineria(x, z) {
        const g = grupo(x, 0, z,
            malla(new THREE.BoxGeometry(7, 4, 6), "#7d8ab8", { y: 2 }),
            malla(new THREE.CylinderGeometry(1.4, 1.4, 5.5, 10), "#b7c3ea", { x: -2.2, y: 4.5, z: -1 }),
            malla(new THREE.CylinderGeometry(1.1, 1.1, 4.5, 10), "#b7c3ea", { x: 0.6, y: 4.6, z: -1.4 }),
            malla(new THREE.CylinderGeometry(0.5, 0.6, 4, 8), "#5b6390", { x: 2.5, y: 5, z: 1.5 }),
            malla(new THREE.BoxGeometry(2.4, 2.2, 0.3), "#3d4570", { y: 1.4, z: 3.05 }));
        const cristal = malla(new THREE.OctahedronGeometry(1, 0), "#7fe3ff", { x: -2.2, y: 8.3, z: -1, extra: { emissive: "#36a9e0", emissiveIntensity: 0.7 } });
        cristal.scale.y = 1.6;
        g.add(cristal);
        g.userData.gira = cristal;
        g.userData.chimenea = new THREE.Vector3(2.5, 7.2, 1.5);
        return g;
    }
    function laboratorio(x, z) {
        const vidrio = new THREE.MeshStandardMaterial({ color: "#9ff3ff", transparent: true, opacity: 0.45, roughness: 0.1, flatShading: true });
        const g = grupo(x, 0, z,
            malla(new THREE.CylinderGeometry(4, 4.4, 2.6, 14), "#eef2ff", { y: 1.3 }),
            malla(new THREE.SphereGeometry(3.7, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), vidrio, { y: 2.6 }),
            malla(new THREE.CylinderGeometry(0.5, 0.9, 1.6, 8), "#b16bff", { x: -1, y: 3.4, extra: { emissive: "#7a2bd6", emissiveIntensity: 0.5 } }),
            malla(new THREE.CylinderGeometry(0.4, 0.8, 1.3, 8), "#5cf29a", { x: 1.2, y: 3.3, z: 0.6, extra: { emissive: "#1fa65a", emissiveIntensity: 0.5 } }),
            malla(new THREE.CylinderGeometry(0.1, 0.1, 3, 5), "#cfd6ff", { y: 7.4 }),
            malla(new THREE.SphereGeometry(0.4, 8, 6), "#ff6fd8", { y: 9, extra: { emissive: "#ff2fb8", emissiveIntensity: 1 } }));
        g.userData.chimenea = new THREE.Vector3(0, 9.2, 0);
        return g;
    }
    function obra(x, z, nivel) {
        const g = grupo(x, 0, z,
            malla(new THREE.BoxGeometry(7, 0.3, 7), "#c9a272", { y: 0.15 }),
            malla(new THREE.BoxGeometry(1.8, 1.8, 1.8), "#c98a4b", { x: -1.8, y: 0.9, z: 1 }),
            malla(new THREE.BoxGeometry(1.4, 1.4, 1.4), "#d9a066", { x: -1.5, y: 2.5, z: 1.2 }),
            malla(new THREE.BoxGeometry(1.6, 1.6, 1.6), "#c98a4b", { x: 1.6, y: 0.8, z: -1.5 }));
        for (const [cx, cz] of [[-3.3, -3.3], [3.3, -3.3], [-3.3, 3.3], [3.3, 3.3]]) g.add(malla(new THREE.ConeGeometry(0.5, 1.6, 6), "#ff8a3a", { x: cx, y: 0.8, z: cz }));
        const c = cartel(`🔒 Nivel ${nivel}`);
        c.position.y = 4.5;
        g.add(c);
        return g;
    }
    const fabricas3d = {};
    const POS_FABRICAS = { horno: [8, -20, horno], refineria: [-6, -23, refineria], laboratorio: [24, 8, laboratorio] };
    function construirFabrica(id) {
        const [x, z, constructor] = POS_FABRICAS[id];
        const viejo = fabricas3d[id];
        if (viejo) {
            isla.remove(viejo.grupo);
            for (let i = clicables.length - 1; i >= 0; i--) if (clicables[i].userData.id === id) clicables.splice(i, 1);
            if (objetos.get(id)?.burbuja) objetos.get(id).burbuja = null;
        }
        const listo = desbloqueado(FABRICAS[id]);
        const g = listo ? constructor(x, z) : obra(x, z, FABRICAS[id].nivel);
        g.rotation.y = Math.PI / 4;
        isla.add(g);
        fabricas3d[id] = { grupo: g, listo };
        registrar(id, listo ? FABRICAS[id].nombre : `${FABRICAS[id].nombre} (en obra)`, g, listo ? 10 : 6,
            () => (desbloqueado(FABRICAS[id]) ? accionFabrica(id) : popupTexto(id, `🔒 ${FABRICAS[id].nombre}`, `Se construye al llegar al nivel ${FABRICAS[id].nivel}.`)));
    }
    // Muelle mercante y nave
    const naveMercante = new THREE.Group();
    function muelle() {
        const g = grupo(26, 0, 22,
            malla(new THREE.CylinderGeometry(6, 6.4, 0.8, 8), "#b98a5a", { y: 0.4 }),
            malla(new THREE.CylinderGeometry(4.6, 4.6, 0.85, 8), "#d9a066", { y: 0.45 }));
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            g.add(malla(new THREE.SphereGeometry(0.35, 6, 4), "#ffd23f", { x: Math.cos(a) * 5.5, y: 1, z: Math.sin(a) * 5.5, extra: { emissive: "#ffb000", emissiveIntensity: 0.9 }, sombra: false }));
        }
        naveMercante.add(
            malla(new THREE.CylinderGeometry(4.2, 5, 1.2, 16), "#c9cfe8", { y: 0 }),
            malla(new THREE.CylinderGeometry(5, 3.4, 0.9, 16), "#9aa6d6", { y: -0.95 }),
            malla(new THREE.SphereGeometry(2.4, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#7fe3ff", transparent: true, opacity: 0.7, roughness: 0.1 }), { y: 0.6 }));
        for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2;
            naveMercante.add(malla(new THREE.SphereGeometry(0.28, 6, 4), i % 2 ? "#ff6fd8" : "#6fe0c8", { x: Math.cos(a) * 4.6, y: 0, z: Math.sin(a) * 4.6, extra: { emissive: i % 2 ? "#ff2fb8" : "#1fa6a0", emissiveIntensity: 1 }, sombra: false }));
        }
        naveMercante.position.y = 60;
        naveMercante.visible = false;
        g.add(naveMercante);
        isla.add(g);
        registrar("muelle", "Muelle mercante", g, 9, accionMuelle);
    }
    // Antena de la red estelar
    const luzAntena = malla(new THREE.SphereGeometry(0.6, 8, 6), "#ff3b4a", { y: 14, extra: { emissive: "#ff0000", emissiveIntensity: 1 }, sombra: false });
    function antena() {
        const g = grupo(-26, 0, -2,
            malla(new THREE.CylinderGeometry(2.6, 3, 1, 8), "#7d8ab8", { y: 0.5 }),
            malla(new THREE.CylinderGeometry(0.35, 0.6, 13, 6), "#cfd6ff", { y: 7 }));
        for (let i = 0; i < 3; i++) {
            const pata = malla(new THREE.CylinderGeometry(0.2, 0.2, 7, 5), "#9aa6d6", { y: 3.4 });
            const a = (i / 3) * Math.PI * 2;
            pata.position.set(Math.cos(a) * 1.4, 3.4, Math.sin(a) * 1.4);
            pata.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25);
            g.add(pata);
        }
        const plato = malla(new THREE.SphereGeometry(2.4, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.6), "#f6f7ff", { y: 10.5 });
        plato.rotation.x = -2.2;
        g.add(plato, luzAntena);
        isla.add(g);
        registrar("antena", "Antena de la red estelar", g, 16, accionAntena);
    }

    granero(); tablero(); plataforma(); muelle(); antena();
    for (const id of Object.keys(FABRICAS)) construirFabrica(id);

    /* ---------- Burbujas (íconos flotantes) ---------- */
    function burbuja(id, emoji) {
        const o = objetos.get(id);
        if (!o || o.emoji === emoji) return;
        if (o.burbuja) { o.grupo.remove(o.burbuja); o.burbuja = null; }
        o.emoji = emoji;
        if (!emoji) return;
        o.burbuja = insignia(emoji);
        o.burbuja.position.y = o.tope;
        o.burbuja.userData.base = o.tope;
        o.grupo.add(o.burbuja);
    }

    /* ---------- Humo ---------- */
    const texHumo = texturaCanvas(64, 64, (g) => {
        const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        r.addColorStop(0, "rgba(255,255,255,0.95)"); r.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    });
    const humos = [];
    function soltarHumo(id) {
        const g = fabricas3d[id].grupo;
        const p = g.localToWorld(g.userData.chimenea.clone());
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texHumo, transparent: true, depthWrite: false, opacity: 0.8 }));
        s.position.copy(p);
        s.scale.setScalar(1.2);
        escena.add(s);
        humos.push({ s, vida: 0 });
    }

    /* ---------- Cámara: arrastrar, zoom, click ---------- */
    const camaraEstado = { objetivo: new THREE.Vector3(0, 0, 0), distancia: 105, azimut: Math.PI / 4, polar: 0.9 };
    const punteros = new Map();
    let arrastre = null, pellizco = null;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    function objetoEn(x, y) {
        ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
        raycaster.setFromCamera(ndc, camara);
        const golpe = raycaster.intersectObjects(clicables, false)[0];
        return golpe ? objetos.get(golpe.object.userData.id) : null;
    }
    lienzo.addEventListener("pointerdown", (e) => {
        lienzo.setPointerCapture(e.pointerId);
        punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (punteros.size === 1) arrastre = { x: e.clientX, y: e.clientY, movido: 0 };
        if (punteros.size === 2) { const [a, b] = [...punteros.values()]; pellizco = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: camaraEstado.distancia }; arrastre = null; }
    });
    lienzo.addEventListener("pointermove", (e) => {
        const previo = punteros.get(e.pointerId);
        if (previo) {
            punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pellizco && punteros.size === 2) {
                const [a, b] = [...punteros.values()];
                camaraEstado.distancia = THREE.MathUtils.clamp(pellizco.dist * pellizco.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), 45, 160);
            } else if (arrastre) {
                const dx = e.clientX - previo.x, dy = e.clientY - previo.y;
                arrastre.movido += Math.abs(dx) + Math.abs(dy);
                const k = camaraEstado.distancia * 0.0016;
                const az = camaraEstado.azimut;
                camaraEstado.objetivo.x -= (Math.cos(az) * dx + Math.sin(az) * dy) * k;
                camaraEstado.objetivo.z -= (-Math.sin(az) * dx + Math.cos(az) * dy) * k;
                const r = Math.hypot(camaraEstado.objetivo.x, camaraEstado.objetivo.z);
                if (r > 32) camaraEstado.objetivo.multiplyScalar(32 / r);
                if (arrastre.movido > 6) api.alMover?.();
            }
        } else {
            const o = objetoEn(e.clientX, e.clientY);
            lienzo.style.cursor = o ? "pointer" : "grab";
            api.alPasar?.(o, e.clientX, e.clientY);
        }
    });
    const soltar = (e) => {
        const fueClick = arrastre && arrastre.movido < 7 && punteros.size === 1;
        punteros.delete(e.pointerId);
        if (punteros.size < 2) pellizco = null;
        if (fueClick) {
            const o = objetoEn(e.clientX, e.clientY);
            api.alTocar?.(o, e.clientX, e.clientY);
        }
        if (punteros.size === 0) arrastre = null;
    };
    lienzo.addEventListener("pointerup", soltar);
    lienzo.addEventListener("pointercancel", soltar);
    lienzo.addEventListener("wheel", (e) => {
        e.preventDefault();
        camaraEstado.distancia = THREE.MathUtils.clamp(camaraEstado.distancia * Math.exp(e.deltaY * 0.001), 45, 160);
    }, { passive: false });

    function ajustar() {
        renderer.setSize(innerWidth, innerHeight, false);
        camara.aspect = innerWidth / innerHeight;
        // En pantallas angostas se aleja un poco la cámara para que entre la colonia.
        camara.fov = camara.aspect < 1 ? 42 : 30;
        camara.updateProjectionMatrix();
    }
    addEventListener("resize", ajustar);
    ajustar();

    /* ---------- Animaciones puntuales ---------- */
    let animCohete = null, animMercante = null;
    const facil = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);

    /* ---------- Bucle ---------- */
    const camaraPos = new THREE.Vector3();
    let ultimo = performance.now();
    function cuadro(t) {
        const dt = Math.min(0.05, (t - ultimo) / 1000);
        ultimo = t;
        const { objetivo, distancia, azimut, polar } = camaraEstado;
        camaraPos.set(Math.sin(polar) * Math.sin(azimut), Math.cos(polar), Math.sin(polar) * Math.cos(azimut)).multiplyScalar(distancia).add(objetivo);
        camara.position.lerp(camaraPos, 1 - Math.exp(-10 * dt));
        camara.lookAt(objetivo);

        // Cultivos
        jugador.parcelas.forEach((p, i) => {
            const parcela = parcelas[i];
            const tipo = p ? p.producto : null;
            if (parcela.tipo !== tipo) {
                parcela.cultivo.clear();
                parcela.tipo = tipo;
                parcela.modelo = tipo ? modeloCultivo(tipo) : null;
                if (parcela.modelo) parcela.cultivo.add(parcela.modelo);
            }
            if (parcela.modelo) {
                const pr = progreso(p.inicio, PRODUCTOS[tipo].tiempo);
                const objetivoEscala = pr >= 1 ? 1 + Math.sin(t * 0.005 + i) * 0.04 : 0.2 + pr * 0.65;
                parcela.modelo.scale.y += (objetivoEscala - parcela.modelo.scale.y) * 0.1;
                parcela.modelo.scale.x = parcela.modelo.scale.z = 0.6 + Math.min(1, pr) * 0.4;
            }
        });
        // Burbujas que rebotan
        for (const o of objetos.values()) if (o.burbuja) o.burbuja.position.y = o.burbuja.userData.base + Math.abs(Math.sin(t * 0.004)) * 0.8;
        // Rocas y detalles
        for (const r of rocasFlotantes) { r.position.y += Math.sin(t * 0.001 + r.userData.fase) * 0.01; r.rotation.y += dt * 0.2; }
        if (fabricas3d.refineria?.listo) fabricas3d.refineria.grupo.userData.gira.rotation.y += dt;
        luzAntena.material.emissiveIntensity = Math.sin(t * 0.006) > 0 ? 1.2 : 0.2;
        naveMercante.rotation.y += dt * 0.6;
        // Humo
        for (let i = humos.length - 1; i >= 0; i--) {
            const h = humos[i];
            h.vida += dt;
            h.s.position.y += dt * 2.2;
            h.s.position.x += dt * 0.6;
            h.s.scale.setScalar(1.2 + h.vida * 1.6);
            h.s.material.opacity = Math.max(0, 0.8 - h.vida * 0.4);
            if (h.vida > 2) { escena.remove(h.s); h.s.material.dispose(); humos.splice(i, 1); }
        }
        // Cohete
        if (animCohete) {
            const p = Math.min(1, (t - animCohete) / 4200);
            llamaCohete.visible = p < 0.55;
            llamaCohete.scale.y = 0.8 + Math.random() * 0.5;
            cohete.position.y = 0.9 + (p < 0.55 ? Math.pow(p / 0.55, 2.2) * 120 : 120 * (1 - facil((p - 0.55) / 0.45)));
            cohete.position.x = p < 0.55 ? Math.sin(t * 0.08) * 0.08 : 0;
            if (p >= 1) { animCohete = null; cohete.position.set(0, 0.9, 0); }
        }
        // Nave mercante
        if (animMercante) {
            const { inicio, desde, hasta } = animMercante;
            const p = Math.min(1, (t - inicio) / 2600);
            naveMercante.position.y = desde + (hasta - desde) * facil(p);
            if (p >= 1) { naveMercante.visible = hasta < 30; animMercante = null; }
        }
        api.alCuadro?.();
        renderer.render(escena, camara);
        requestAnimationFrame(cuadro);
    }

    const api = {
        alTocar: null, alPasar: null, alMover: null, alCuadro: null,
        objeto: (id) => objetos.get(id),
        burbuja, soltarHumo,
        reconstruir() { for (const id of Object.keys(FABRICAS)) if (fabricas3d[id].listo !== desbloqueado(FABRICAS[id])) construirFabrica(id); },
        /** Coordenadas en pantalla de la parte de arriba de un objeto. */
        enPantalla(id, alto = null) {
            const o = objetos.get(id);
            const v = o.grupo.localToWorld(new THREE.Vector3(0, alto ?? o.tope - 1, 0)).project(camara);
            return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, visible: v.z < 1 };
        },
        lanzarCohete() { animCohete = performance.now(); },
        mercante(llega) {
            naveMercante.visible = true;
            animMercante = { inicio: performance.now(), desde: naveMercante.position.y, hasta: llega ? 2.4 : 70 };
        },
        mercanteInmediato(presente) { naveMercante.visible = presente; naveMercante.position.y = presente ? 2.4 : 70; },
        arrancar() { requestAnimationFrame(cuadro); }
    };
    return api;
}

let granja = null;

/* =============================== Popups, avisos flotantes y banda =============================== */

let popupAncla = null;
function abrirPopup(id, nodos) {
    $("popup").replaceChildren(...nodos);
    $("popup").hidden = false;
    popupAncla = id;
    posicionarPopup();
}
function cerrarPopup() { $("popup").hidden = true; popupAncla = null; }
function posicionarPopup() {
    if (!popupAncla || $("popup").hidden) return;
    const { x, y } = granja.enPantalla(popupAncla);
    const p = $("popup");
    const ancho = p.offsetWidth, alto = p.offsetHeight;
    p.style.left = `${Math.max(8, Math.min(innerWidth - ancho - 8, x - ancho / 2))}px`;
    p.style.top = `${Math.max(70, Math.min(innerHeight - alto - 8, y - alto - 14))}px`;
}
function popupTexto(id, titulo, texto, extra = []) {
    abrirPopup(id, [crear("strong", "popup__titulo", titulo), crear("p", "popup__texto", texto), ...extra]);
}
function flotante(texto, id, clase = "") {
    const { x, y } = granja.enPantalla(id);
    const f = crear("div", `flotante ${clase}`, texto);
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    $("flotantes").appendChild(f);
    setTimeout(() => f.remove(), 1600);
}
let modoPlantar = null;
function empezarPlantar(producto) {
    modoPlantar = producto;
    $("bandaTexto").textContent = `Plantando ${PRODUCTOS[producto].icono} ${PRODUCTOS[producto].nombre}: tocá más parcelas vacías.`;
    $("banda").hidden = false;
}
function terminarPlantar() { modoPlantar = null; $("banda").hidden = true; }

/* =============================== Acciones sobre la colonia =============================== */

function plantar(i, producto) {
    if (jugador.parcelas[i]) return false;
    jugador.parcelas[i] = { producto, inicio: ahora() };
    guardarJugador();
    sonido.clic();
    return true;
}

function cosechar(i) {
    const p = jugador.parcelas[i];
    if (libre() < 2) { sonido.error(); flotante("¡Granero lleno!", `parcela-${i}`, "flotante--error"); return; }
    jugador.parcelas[i] = null;
    agregar(p.producto, 2);
    sumarXp(PRODUCTOS[p.producto].xp);
    guardarJugador();
    sonido.caja();
    flotante(`+2 ${PRODUCTOS[p.producto].icono}`, `parcela-${i}`);
    pintarHud();
}

function accionParcela(i) {
    const p = jugador.parcelas[i];
    const id = `parcela-${i}`;
    if (!p) {
        if (modoPlantar) { plantar(i, modoPlantar); return; }
        const opciones = Object.entries(PRODUCTOS).filter(([, d]) => d.cultivo).map(([pid, d]) => {
            const b = crear("button", "semilla");
            b.type = "button";
            b.disabled = !desbloqueado(d);
            b.append(crear("span", "semilla__icono", desbloqueado(d) ? d.icono : "🔒"), crear("span", "semilla__nombre", d.nombre), crear("span", "semilla__tiempo", desbloqueado(d) ? `⏱ ${reloj(d.tiempo)}` : `Nivel ${d.nivel}`));
            b.addEventListener("click", () => { plantar(i, pid); cerrarPopup(); empezarPlantar(pid); });
            return b;
        });
        const semillas = crear("div", "semillas");
        semillas.append(...opciones);
        abrirPopup(id, [crear("strong", "popup__titulo", "¿Qué plantamos?"), semillas]);
        return;
    }
    if (progreso(p.inicio, PRODUCTOS[p.producto].tiempo) >= 1) { cosechar(i); return; }
    const d = PRODUCTOS[p.producto];
    popupTexto(id, `${d.icono} ${d.nombre}`, `Listo en ${reloj(restante(p.inicio, d.tiempo))}`);
}

function accionFabrica(id) {
    const f = jugador.fabricas[id];
    if (f && progreso(f.inicio, PRODUCTOS[f.producto].tiempo) >= 1) {
        if (libre() < 1) { sonido.error(); flotante("¡Granero lleno!", id, "flotante--error"); return; }
        agregar(f.producto, 1);
        sumarXp(PRODUCTOS[f.producto].xp);
        delete jugador.fabricas[id];
        guardarJugador();
        sonido.moneda();
        flotante(`+1 ${PRODUCTOS[f.producto].icono}`, id);
        granja.burbuja(id, null);
        pintarHud();
        return;
    }
    abrirFabrica(id);
}

let fabricaAbierta = null;
function abrirFabrica(id) {
    fabricaAbierta = id;
    sonido.clic();
    $("fabricaTitulo").textContent = FABRICAS[id].nombre;
    pintarFabrica();
    $("fabrica").hidden = false;
}
function pintarFabrica() {
    const id = fabricaAbierta;
    if (!id) return;
    const f = jugador.fabricas[id];
    const estado = $("fabricaEstado");
    if (f) {
        const d = PRODUCTOS[f.producto];
        const pr = progreso(f.inicio, d.tiempo);
        const barra = crear("div", "capacidad__barra");
        const relleno = crear("div", "capacidad__relleno");
        relleno.style.width = `${pr * 100}%`;
        barra.appendChild(relleno);
        estado.replaceChildren(crear("span", "fabrica-estado__icono", d.icono), crear("strong", null, pr >= 1 ? `¡${d.nombre} listo! Tocá el edificio para recogerlo.` : `Produciendo ${d.nombre}… ${reloj(restante(f.inicio, d.tiempo))}`), barra);
    } else estado.replaceChildren(crear("strong", null, "Elegí qué producir."));
    $("fabricaRecetas").replaceChildren(...Object.entries(PRODUCTOS).filter(([, d]) => d.fabrica === id).map(([pid, d]) => {
        const tarjeta = crear("div", "receta" + (desbloqueado(d) ? "" : " receta--bloqueada"));
        const ingredientes = crear("div", "receta__ingredientes");
        for (const [ing, n] of Object.entries(d.receta)) {
            ingredientes.appendChild(crear("span", "ficha" + (cantidad(ing) >= n ? " ficha--ok" : " ficha--falta"), `${PRODUCTOS[ing].icono} ${cantidad(ing)}/${n}`));
        }
        const boton = crear("button", "boton boton--chico", desbloqueado(d) ? `Producir · ${reloj(d.tiempo)}` : `🔒 Nivel ${d.nivel}`);
        boton.type = "button";
        boton.disabled = !desbloqueado(d) || !!f || !tiene(d.receta);
        boton.addEventListener("click", () => {
            quitar(d.receta);
            jugador.fabricas[id] = { producto: pid, inicio: ahora() };
            guardarJugador();
            sonido.clic();
            pintarFabrica();
        });
        const titulo = crear("div", "receta__titulo");
        titulo.append(crear("span", "receta__icono", d.icono), crear("strong", null, d.nombre), crear("small", null, `vale 🪙 ${d.precio}`));
        tarjeta.append(titulo, ingredientes, boton);
        return tarjeta;
    }));
}

const ICONOS_FABRICA = { horno: "☀️", refineria: "⚙️", laboratorio: "🔬" };
function abrirConstruir() {
    sonido.clic();
    $("construirLista").replaceChildren(...Object.entries(FABRICAS).map(([id, fab]) => {
        const libre = desbloqueado(fab);
        const tarjeta = crear("div", "receta" + (libre ? "" : " receta--bloqueada"));
        const titulo = crear("div", "receta__titulo");
        titulo.append(crear("span", "receta__icono", ICONOS_FABRICA[id] || "🏭"), crear("strong", null, fab.nombre),
            crear("small", null, libre ? "Construida" : `Se construye en nivel ${fab.nivel}`));
        const produce = Object.values(PRODUCTOS).filter((d) => d.fabrica === id).map((d) => d.icono).join(" ");
        const boton = crear("button", "boton boton--chico", libre ? "Abrir" : `🔒 Nivel ${fab.nivel}`);
        boton.type = "button";
        boton.disabled = !libre;
        boton.addEventListener("click", () => { $("construir").hidden = true; abrirFabrica(id); });
        tarjeta.append(titulo, crear("div", "receta__ingredientes", produce ? `Produce: ${produce}` : ""), boton);
        return tarjeta;
    }));
    $("construir").hidden = false;
}

let ordenGranero = null;
async function ordenarGranero(algoritmo) {
    const criterio = $("graneroCriterio").value;
    const items = Object.entries(PRODUCTOS).filter(([id]) => cantidad(id) > 0);
    if (items.length < 2) { $("graneroOrden").textContent = "Necesitás al menos 2 productos distintos para ordenar."; return; }
    // Cada producto se manda como mineral: peso y valor del lote que hay en el granero.
    const cuerpo = items.map(([id, d]) => ({ nombre: d.nombre, peso: d.peso * cantidad(id), valor: d.precio * cantidad(id) }));
    sonido.clic();
    try {
        const r = await enviarJson(`/api/minerales/ordenar?algoritmo=${algoritmo}&criterio=${criterio}&direccion=desc`, cuerpo);
        const lista = r.resultado || [];
        ordenGranero = lista.map((m) => m.nombre);
        const textoCriterio = { valor: "valor total", peso: "peso total", ratio: "valor por tonelada" }[criterio];
        $("graneroOrden").textContent = `${r.algoritmoUtilizado || algoritmo}: ordenado por ${textoCriterio}, de mayor a menor.`;
        pintarGranero();
    } catch (e) {
        $("graneroOrden").textContent = e.message;
    }
}

function abrirGranero() {
    sonido.clic();
    pintarGranero();
    $("granero").hidden = false;
}
const costoAmpliar = () => 60 + (jugador.capacidad - 40) * 4;
function pintarGranero() {
    $("graneroBarra").style.width = `${Math.min(1, ocupado() / jugador.capacidad) * 100}%`;
    $("graneroTexto").textContent = `${ocupado()} / ${jugador.capacidad}`;
    let items = Object.entries(PRODUCTOS).filter(([id]) => cantidad(id) > 0);
    if (ordenGranero) {
        const pos = new Map(ordenGranero.map((n, i) => [n, i]));
        items = items.filter(([, d]) => pos.has(d.nombre)).sort(([, a], [, b]) => pos.get(a.nombre) - pos.get(b.nombre))
            .concat(items.filter(([, d]) => !pos.has(d.nombre)));
    }
    $("graneroItems").replaceChildren(...(items.length ? items.map(([id, d]) => {
        const c = crear("div", "item");
        c.title = d.nombre;
        c.append(crear("span", "item__icono", d.icono), crear("span", "item__cantidad", `×${cantidad(id)}`), crear("small", "item__nombre", d.nombre));
        return c;
    }) : [crear("p", "vacio", "El granero está vacío. ¡A cosechar!")]));
    const costo = costoAmpliar();
    $("btnAmpliar").textContent = `Ampliar +20 · 🪙 ${costo}`;
    $("btnAmpliar").disabled = jugador.monedas < costo;
}

function abrirPedidos() {
    sonido.clic();
    llenarPedidos();
    pintarPedidos();
    $("pedidos").hidden = false;
}
function pintarPedidos() {
    $("listaPedidos").replaceChildren(...jugador.pedidos.map((p) => {
        const m = MINIJUEGOS[p.tipo];
        const listo = pedidoListo(p);
        const nota = crear("article", "pedido" + (listo ? " pedido--listo" : ""));
        nota.append(crear("span", "pedido__chinche"));
        const destino = p.tipo === "reparto" ? p.paradas.map(nombre).join(" · ") : nombre(p.destino);
        nota.append(crear("span", "pedido__tipo", `${m.icono} ${m.nombre}`), crear("strong", "pedido__destino", destino));
        const items = crear("div", "pedido__items");
        for (const [id, n] of Object.entries(p.items)) items.appendChild(crear("span", "ficha" + (cantidad(id) >= n ? " ficha--ok" : " ficha--falta"), `${PRODUCTOS[id].icono} ${cantidad(id)}/${n}`));
        const premio = crear("div", "pedido__premio");
        premio.append(crear("span", null, `🪙 ${p.monedas}`), crear("span", null, `⭐ ${p.xp}`));
        const acciones = crear("div", "pedido__acciones");
        const enviar = crear("button", "boton boton--chico", "Enviar 🚀");
        enviar.type = "button";
        enviar.disabled = !listo;
        enviar.addEventListener("click", () => empezarMinijuego({ tipo: p.tipo, pedido: p }));
        const tirar = crear("button", "boton boton--chico boton--rojo", "🗑");
        tirar.type = "button";
        tirar.title = "Descartar pedido";
        tirar.addEventListener("click", () => {
            jugador.pedidos = jugador.pedidos.filter((x) => x !== p);
            llenarPedidos();
            guardarJugador();
            sonido.clic();
            pintarPedidos();
        });
        acciones.append(tirar, enviar);
        nota.append(items, crear("small", "pedido__rival", `Rival: ${m.algoritmo}`), premio, acciones);
        return nota;
    }));
}

function accionMuelle() {
    if (jugador.nivel < MINIJUEGOS.carga.nivel) return popupTexto("muelle", "🔒 Muelle mercante", `Las naves mercantes llegan desde el nivel ${MINIJUEGOS.carga.nivel}.`);
    if (ahora() < jugador.mercante) return popupTexto("muelle", "🛸 Nave mercante", `La próxima nave llega en ${reloj(Math.ceil((jugador.mercante - ahora()) / 1000))}.`);
    const lotes = lotesMercante();
    if (!lotes) return popupTexto("muelle", "🛸 Nave mercante", "Quiere comprar, pero necesitás al menos 3 productos distintos en el granero.");
    empezarMinijuego({ tipo: "carga", lotes });
}
function lotesMercante() {
    const disponibles = mezclar(Object.keys(PRODUCTOS).filter((id) => cantidad(id) > 0)).slice(0, 6);
    if (disponibles.length < 3) return null;
    return disponibles.map((id) => {
        const k = Math.min(cantidad(id), 1 + azar(3));
        const d = PRODUCTOS[id];
        return { id, k, lote: [`${d.nombre} ×${k}`, d.peso * k + azar(2), Math.round(d.precio * k * 1.3) + azar(4)] };
    });
}

function accionAntena() {
    if (jugador.nivel < MINIJUEGOS.red.nivel) return popupTexto("antena", "🔒 Antena", `La red estelar se activa en el nivel ${MINIJUEGOS.red.nivel}.`);
    if (ahora() < jugador.red) return popupTexto("antena", "📡 Red estelar", `La antena se recarga en ${reloj(Math.ceil((jugador.red - ahora()) / 1000))}.`);
    empezarMinijuego({ tipo: "red" });
}

/* =============================== Progresión =============================== */

let subidaPendiente = [];
function sumarXp(n) {
    jugador.xp += n;
    while (jugador.xp >= xpParaNivel(jugador.nivel)) {
        jugador.xp -= xpParaNivel(jugador.nivel);
        jugador.nivel++;
        subidaPendiente.push(jugador.nivel);
    }
    if (subidaPendiente.length && !tarea) mostrarSubida();
}

function pintarHud() {
    $("hudNivel").textContent = jugador.nivel;
    const necesario = xpParaNivel(jugador.nivel);
    $("hudXp").style.width = `${Math.min(1, jugador.xp / necesario) * 100}%`;
    $("hudXpTexto").textContent = `${jugador.xp} / ${necesario}`;
    $("hudMonedas").textContent = numero(jugador.monedas);
    $("marcaPedidos").hidden = !jugador.pedidos.some(pedidoListo);
}

function mostrarSubida() {
    const niveles = subidaPendiente;
    subidaPendiente = [];
    $("subidaNivel").textContent = niveles[niveles.length - 1];
    const nuevos = [
        ...Object.values(PRODUCTOS).filter((d) => niveles.includes(d.nivel)).map((d) => [d.icono, d.nombre, d.cultivo ? "Nuevo cultivo" : "Nueva receta"]),
        ...Object.values(FABRICAS).filter((d) => niveles.includes(d.nivel)).map((d) => ["🏗️", d.nombre, "Nuevo edificio"]),
        ...Object.values(MINIJUEGOS).filter((d) => niveles.includes(d.nivel)).map((d) => [d.icono, d.nombre, `Rival: ${d.algoritmo}`])
    ];
    $("subidaDesbloqueos").replaceChildren(...(nuevos.length
        ? nuevos.map(([icono, titulo, sub]) => {
            const d = crear("div", "desbloqueo");
            d.append(crear("span", "desbloqueo__icono", icono), crear("strong", null, titulo), crear("small", null, sub));
            return d;
        })
        : [crear("p", "desbloqueos__texto", "¡Los pedidos ahora pagan más!")]));
    granja.reconstruir();
    sonido.exito();
    $("subida").hidden = false;
}

/* =============================== Minijuegos =============================== */

let tarea = null;          // { tipo, pedido?, lotes?, controlador, resultado }
let controlador = null;    // lo usan las mecánicas de nivel (refrescarHud)
const FABRICAS_JUEGO = { envio: nivelViaje, segura: nivelViaje, reparto: nivelReparto, carga: nivelCarga, red: nivelRed };

async function empezarMinijuego(t) {
    sonido.clic();
    cerrarPopup();
    for (const id of ["pedidos", "granero", "fabrica", "resultado"]) $(id).hidden = true;
    tarea = t;
    const m = MINIJUEGOS[t.tipo];
    let def;
    if (t.tipo === "envio") def = { tipo: "viaje", origen: BASE, destino: t.pedido.destino, margen: 1.35 };
    else if (t.tipo === "segura") { def = { tipo: "segura", origen: BASE, destino: t.pedido.destino, holgura: 1.2 }; }
    else if (t.tipo === "reparto") def = { tipo: "reparto", base: BASE, paradas: t.pedido.paradas };
    else if (t.tipo === "carga") {
        const lotes = t.lotes.map((l) => l.lote);
        const total = lotes.reduce((s, l) => s + l[1], 0);
        def = { tipo: "carga", lotes, capacidad: Math.max(Math.max(...lotes.map((l) => l[1])) + 1, Math.round(total * 0.5)) };
    } else {
        jugador.redPrim = !jugador.redPrim;
        def = { tipo: "red", metodo: jugador.redPrim ? "prim" : "kruskal" };
    }
    t.def = def;

    $("juegoIcono").textContent = m.icono;
    $("juegoTipo").textContent = `${m.nombre} · rival: ${def.metodo ? (def.metodo === "prim" ? "Prim" : "Kruskal") : m.algoritmo}`;
    $("juegoTitulo").textContent = t.pedido ? (t.pedido.destino ? `Pedido para ${nombre(t.pedido.destino)}` : "Reparto por la galaxia") : m.nombre;
    $("juegoObjetivo").textContent = "Preparando…";
    $("indicadores").replaceChildren();
    $("escena").replaceChildren(crear("p", "estado-carga", "Calculando…"));
    $("burbujaTexto").textContent = "La computadora de a bordo está pensando…";
    $("btnOcultarSolucion").hidden = true;
    $("juego").hidden = false;
    try {
        const copia = JSON.parse(JSON.stringify(def));
        if (t.tipo === "segura") await prepararDef(copia, "segura");
        if (tarea !== t) return;
        controlador = FABRICAS_JUEGO[t.tipo](copia);
        if (controlador.preparar) await controlador.preparar();
    } catch (e) {
        avisar(e.message);
        if (tarea === t) cerrarMinijuego();
        return;
    }
    if (tarea !== t) return;
    $("juegoObjetivo").textContent = controlador.objetivo;
    controlador.montar($("escena"));
    refrescarHud();
}

function cerrarMinijuego() {
    if (tarea?.lanzarCohete) { granja.lanzarCohete(); sonido.despegue(); }
    tarea = null;
    controlador = null;
    $("juego").hidden = true;
    $("resultado").hidden = true;
    pintarHud();
    if (subidaPendiente.length) mostrarSubida();
}

const ICONOS_HUD = {
    "Combustible": "⛽", "Combustible usado": "⛽", "Saltos disponibles": "🚀", "Peso a bordo": "⚖️",
    "Valor de la carga": "💰", "Balizas": "📡", "Costo de la red": "💠", "Entregas": "📦"
};
function refrescarHud() {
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
    if (!tarea?.viendoSolucion) $("burbujaTexto").textContent = controlador.ayuda();
    $("btnDeshacer").disabled = !!tarea?.resultado || !controlador.puedeDeshacer();
}

/** Las mecánicas llaman a esta función al terminar. */
function terminar(r) {
    const t = tarea;
    if (!t || t.resultado) return;
    const botin = { monedas: 0, xp: 0, lineas: [], grado: null };
    if (r.exito) {
        const e = Math.max(0, Math.min(1, r.eficiencia));
        const grado = GRADOS.find((g) => e >= g.minimo);
        botin.grado = grado;
        if (t.pedido) {
            quitar(t.pedido.items);
            botin.monedas = Math.round(t.pedido.monedas * grado.factor);
            botin.xp = t.pedido.xp;
            botin.lineas.push(["Pago del pedido", t.pedido.monedas], [`Ruta ${grado.nombre.replace(/[¡!]/g, "")} x${grado.factor}`, botin.monedas - t.pedido.monedas]);
            jugador.pedidos = jugador.pedidos.filter((p) => p !== t.pedido);
            llenarPedidos();
            jugador.stats.pedidos++;
            t.lanzarCohete = true;   // despega al volver a la colonia, para que se vea
        } else if (t.tipo === "carga") {
            const vendidos = t.lotes.filter((l) => (r.cargados || []).includes(l.lote[0]));
            const valor = vendidos.reduce((s, l) => s + l.lote[2], 0);
            for (const l of vendidos) quitar({ [l.id]: l.k });
            botin.monedas = Math.round(valor * grado.factor);
            botin.xp = 4 + vendidos.length * 2;
            botin.lineas.push(["Venta de la carga", valor], [`Carga ${grado.nombre.replace(/[¡!]/g, "")} x${grado.factor}`, botin.monedas - valor]);
            jugador.mercante = ahora() + ESPERA_MERCANTE;
            granja.mercante(false);
            granja.burbuja("muelle", null);
        } else if (t.tipo === "red") {
            botin.monedas = Math.round(120 * grado.factor);
            botin.xp = 30;
            botin.lineas.push(["Red conectada", 120], [`Red ${grado.nombre.replace(/[¡!]/g, "")} x${grado.factor}`, botin.monedas - 120]);
            jugador.red = ahora() + ESPERA_RED;
            granja.burbuja("antena", null);
        }
        if (grado.id === "perfecto") jugador.stats.perfectos++;
        jugador.monedas += botin.monedas;
        sumarXp(botin.xp);
    }
    guardarJugador();
    t.resultado = { ...r, botin };
    pintarHud();
    mostrarResultado();
}

function contarHasta(el, destino, prefijo) {
    if (sinAnimacion || destino === 0) { el.textContent = `${prefijo}${destino}`; return; }
    const inicio = performance.now();
    const paso = (tt) => {
        const p = Math.min(1, (tt - inicio) / 900);
        el.textContent = `${prefijo}${Math.round(destino * (1 - Math.pow(1 - p, 3)))}`;
        if (p < 1) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
}

function mostrarResultado() {
    const r = tarea.resultado;
    const { botin } = r;
    $("resultado").classList.toggle("modal--fallo", !r.exito);
    if (r.exito) {
        $("resultadoEstrellas").replaceChildren(...[0, 1, 2].map((k) => {
            const s = crear("span", k < botin.grado.estrellas ? "on" : "", "★");
            s.style.animationDelay = `${0.15 + k * 0.28}s`;
            return s;
        }));
        sonido.exito();
        for (let k = 0; k < botin.grado.estrellas; k++) setTimeout(() => sonido.estrella(k), 300 + k * 280);
        setTimeout(() => sonido.moneda(), 1200);
    } else {
        $("resultadoEstrellas").replaceChildren(crear("span", "resultado__icono-fallo", "💥"));
    }
    $("resultadoTitulo").textContent = r.exito ? botin.grado.nombre : r.titulo;
    const lista = crear("div", "botin__lineas");
    for (const [etiqueta, valor] of botin.lineas) {
        const fila = crear("div", "botin__linea");
        fila.append(crear("span", null, etiqueta), crear("span", null, `${valor >= 0 ? "+" : ""}${valor}`));
        lista.appendChild(fila);
    }
    const total = crear("div", "botin__total");
    const monedas = crear("span", "botin__monedas");
    const xp = crear("span", "botin__xp");
    total.append(monedas, xp);
    $("resultadoBotin").replaceChildren(...(botin.lineas.length ? [lista, total] : [crear("p", "botin__fallo", r.texto)]));
    if (r.exito) { contarHasta(monedas, botin.monedas, "🪙 +"); contarHasta(xp, botin.xp, "⭐ +"); }
    $("resultadoComparacion").replaceChildren(...(r.comparacion || []).map(([etiqueta, valor, tipo]) => {
        const d = crear("div", "dato" + (tipo ? ` dato--${tipo}` : ""));
        d.append(crear("small", null, etiqueta), crear("strong", null, valor));
        return d;
    }));
    $("resultadoTexto").textContent = r.texto || "";
    $("btnSolucion").hidden = !r.solucion;
    $("btnReintentar").hidden = r.exito;
    $("btnContinuar").textContent = r.exito ? "¡Cobrar!" : "Volver a la colonia";
    $("resultado").hidden = false;
    $("btnOcultarSolucion").hidden = true;
    $("btnContinuar").focus({ preventScroll: true });
}

function verSolucion() {
    const r = tarea.resultado;
    $("resultado").hidden = true;
    $("btnOcultarSolucion").hidden = false;
    tarea.viendoSolucion = true;
    $("burbujaTexto").textContent = `Así lo resolvió ${MINIJUEGOS[tarea.tipo].algoritmo}.`;
    r.solucion();
    r.solucion = null;
}

/* =============================== Reloj del juego (cada segundo) =============================== */

let mercanteVisible = null;
function revisar() {
    if (!granja) return;
    // Fábricas: humo mientras producen, ícono cuando terminan
    for (const id of Object.keys(FABRICAS)) {
        const f = jugador.fabricas[id];
        if (!f) { granja.burbuja(id, null); continue; }
        if (progreso(f.inicio, PRODUCTOS[f.producto].tiempo) >= 1) granja.burbuja(id, PRODUCTOS[f.producto].icono);
        else granja.soltarHumo(id);
    }
    // Parcelas listas
    jugador.parcelas.forEach((p, i) => granja.burbuja(`parcela-${i}`, p && progreso(p.inicio, PRODUCTOS[p.producto].tiempo) >= 1 ? PRODUCTOS[p.producto].icono : null));
    // Nave mercante
    const presente = jugador.nivel >= MINIJUEGOS.carga.nivel && ahora() >= jugador.mercante;
    if (presente !== mercanteVisible) {
        if (mercanteVisible === null) granja.mercanteInmediato(presente);
        else if (presente) { granja.mercante(true); avisar("🛸 ¡Llegó una nave mercante al muelle!", "ok"); sonido.exito(); }
        mercanteVisible = presente;
    }
    granja.burbuja("muelle", presente ? "🛸" : null);
    granja.burbuja("antena", jugador.nivel >= MINIJUEGOS.red.nivel && ahora() >= jugador.red ? "📡" : null);
    granja.burbuja("tablero", jugador.pedidos.some(pedidoListo) ? "✅" : null);
    pintarHud();
    if (!$("fabrica").hidden) pintarFabrica();
}

/* =============================== Inicio =============================== */

function pintarBotonSonido() {
    $("btnSonido").textContent = sonido.activo ? "🔊" : "🔇";
    $("btnSonido").setAttribute("aria-pressed", String(sonido.activo));
}

async function cargarDatos() {
    const estado = $("estadoCarga");
    estado.className = "estado-carga";
    estado.textContent = "Preparando tu colonia…";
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
    } catch (e) {
        estado.className = "estado-carga estado-carga--error";
        estado.textContent = `No se pudo conectar con la galaxia: ${e.message} Tocá acá para reintentar.`;
        estado.onclick = cargarDatos;
        return;
    }
    await Promise.race([document.fonts.load('40px "Lilita One"'), esperar(2500)]).catch(() => {});
    try {
        granja = crearGranja();
    } catch (e) {
        estado.className = "estado-carga estado-carga--error";
        estado.textContent = "Tu navegador no pudo iniciar los gráficos 3D (WebGL).";
        return;
    }
    llenarPedidos();
    guardarJugador();
    granja.alTocar = (o) => {
        if (!o) { cerrarPopup(); return; }
        if (modoPlantar && !o.id.startsWith("parcela-")) terminarPlantar();
        cerrarPopup();
        o.accion();
    };
    granja.alPasar = (o, x, y) => {
        const t = $("tooltip");
        t.hidden = !o;
        if (o) { t.textContent = o.nombre; t.style.left = `${x + 14}px`; t.style.top = `${y + 14}px`; }
    };
    granja.alMover = () => { $("tooltip").hidden = true; };
    granja.alCuadro = posicionarPopup;
    granja.arrancar();
    revisar();
    setInterval(revisar, 1000);
    $("pantallaCarga").classList.add("pantalla-carga--fuera");
    setTimeout(() => { $("pantallaCarga").hidden = true; }, 700);
    if (!leer("colonia.bienvenida", false)) {
        guardar("colonia.bienvenida", true);
        setTimeout(() => avisar("¡Bienvenida a tu colonia! Tocá una parcela para plantar, y mirá el tablero de pedidos 📋.", "ok"), 900);
    }
}

function iniciar() {
    pintarBotonSonido();
    pintarHud();
    const desbloquear = () => { sonido.desbloquear(); removeEventListener("pointerdown", desbloquear); removeEventListener("keydown", desbloquear); };
    addEventListener("pointerdown", desbloquear);
    addEventListener("keydown", desbloquear);
    addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        if (modoPlantar) terminarPlantar();
        cerrarPopup();
        for (const id of ["granero", "fabrica", "pedidos"]) $(id).hidden = true;
    });

    $("btnSonido").addEventListener("click", () => { sonido.alternar(); pintarBotonSonido(); });
    $("btnPedidos").addEventListener("click", abrirPedidos);
    $("btnGranero").addEventListener("click", abrirGranero);
    $("btnQuick").addEventListener("click", () => ordenarGranero("quicksort"));
    $("btnMerge").addEventListener("click", () => ordenarGranero("mergesort"));
    $("btnConstruir").addEventListener("click", abrirConstruir);
    $("btnBandaListo").addEventListener("click", terminarPlantar);
    for (const b of document.querySelectorAll("[data-cerrar]")) b.addEventListener("click", () => { sonido.clic(); $(b.dataset.cerrar).hidden = true; fabricaAbierta = b.dataset.cerrar === "fabrica" ? null : fabricaAbierta; });
    $("btnAmpliar").addEventListener("click", () => {
        const costo = costoAmpliar();
        if (jugador.monedas < costo) return;
        jugador.monedas -= costo;
        jugador.capacidad += 20;
        guardarJugador();
        sonido.moneda();
        pintarGranero();
        pintarHud();
    });
    $("btnCerrarJuego").addEventListener("click", () => { sonido.clic(); cerrarMinijuego(); });
    $("btnDeshacer").addEventListener("click", () => { if (controlador?.puedeDeshacer() && !tarea?.resultado) { sonido.clic(); controlador.deshacer(); } });
    $("btnReiniciar").addEventListener("click", () => { if (tarea) { const t = { ...tarea, resultado: null, viendoSolucion: false }; empezarMinijuego(t); } });
    $("btnReintentar").addEventListener("click", () => { const t = { ...tarea, resultado: null, viendoSolucion: false }; empezarMinijuego(t); });
    $("btnContinuar").addEventListener("click", () => { sonido.clic(); cerrarMinijuego(); });
    $("btnSolucion").addEventListener("click", verSolucion);
    $("btnOcultarSolucion").addEventListener("click", () => { tarea.viendoSolucion = false; mostrarResultado(); });
    $("btnSubidaOk").addEventListener("click", () => { sonido.clic(); $("subida").hidden = true; });

    cargarDatos();
}

// Para depurar desde la consola del navegador.
window.colonia = { get jugador() { return jugador; }, get granja() { return granja; }, empezarMinijuego, guardarJugador, revisar };

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
