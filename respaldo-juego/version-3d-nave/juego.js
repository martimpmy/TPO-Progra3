import * as THREE from "three";

// Odisea Galáctica — galaxia 3D: pilotás la nave y competís contra los algoritmos del TPO.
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

/* =============================== Planetas: posiciones y colores =============================== */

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

/* =============================== Bodega (Mochila 0/1) =============================== */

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

/* =============================== HUD, hangar y bitácora =============================== */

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
            renovarContratos();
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

/* =============================== HUD de misión, reloj y resultado =============================== */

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

/* =============================== Tipos de contrato y progresión =============================== */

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
const BASE = "SOL";

const PASO_SALTO = "Cerca de cada planeta hay anillos 💫, uno por carril. Atravesá uno para saltar por ese carril: gasta el combustible que marca.";
const TIPOS = {
    envio: {
        nombre: "Envío urgente", icono: "🚀", color: "#6ff3ff", algoritmo: "Dijkstra", desbloquea: 1, tiempo: 90, monedas: 30, xp: 20,
        pasos: ["Volá con W/↑, girá con A/D y subí o bajá con Espacio y C.", PASO_SALTO, "Llegá al planeta 🏁 gastando lo menos posible: lo directo no siempre es lo más barato."],
        rival: "Expande siempre la estación más cercana usando una cola de prioridad."
    },
    carga: {
        nombre: "Pedido de carga", icono: "📦", color: "#ffc24f", algoritmo: "Mochila 0/1", desbloquea: 1, tiempo: 60, monedas: 40, xp: 25,
        pasos: ["Tocá una caja para subirla a la nave; tocala adentro para bajarla.", "No te pases del peso que aguanta la bodega.", "Juntá el mayor valor posible y despegá."],
        rival: "Con programación dinámica prueba cada caja contra cada capacidad posible."
    },
    segura: {
        nombre: "Ruta segura", icono: "🛡️", color: "#b49bff", algoritmo: "Backtracking", desbloquea: 2, tiempo: 100, monedas: 50, xp: 30,
        pasos: [PASO_SALTO, "Además del combustible, cada salto desgasta los motores: tenés pocos saltos.", "Si te pasás de cualquiera de los dos límites, la nave falla."],
        rival: "Explora rutas y poda las que ya rompen alguno de los límites."
    },
    reparto: {
        nombre: "Reparto múltiple", icono: "🧭", color: "#ff7fb0", algoritmo: "Branch & Bound", desbloquea: 3, tiempo: 150, monedas: 60, xp: 35,
        pasos: [PASO_SALTO, "Pasá por todos los planetas con 📦 en el orden que quieras.", "Volvé a la base 🏠. Gana el recorrido más barato."],
        rival: "Descarta ramas enteras de recorridos usando una cota optimista."
    },
    red: {
        nombre: "Red de balizas", icono: "📡", color: "#5cf29a", algoritmo: "Kruskal", desbloquea: 4, tiempo: 180, monedas: 80, xp: 45,
        pasos: ["Volá libre por la galaxia (Shift = turbo, M = mapa).", "Atravesá el anillo del medio de un carril para tender o quitar una baliza.", "Comunicá todas las estaciones sin cerrar ciclos y gastando lo menos posible."],
        rival: "Ordena los carriles de menor a mayor y usa Union-Find para evitar ciclos."
    }
};

const MEJORAS = [
    { id: "tanque", nombre: "Tanque reforzado", icono: "⛽", descripcion: "+10 % de combustible en envíos y repartos.", max: 3, costo: (n) => 90 + n * 90 },
    { id: "bodega", nombre: "Bodega ampliada", icono: "📦", descripcion: "+2 t de capacidad en los pedidos de carga.", max: 3, costo: (n) => 110 + n * 100 },
    { id: "motor", nombre: "Motor de salto", icono: "🔥", descripcion: "+6 % de combustible permitido en las rutas seguras.", max: 3, costo: (n) => 130 + n * 110 },
    { id: "reloj", nombre: "Cronómetro cuántico", icono: "⏱️", descripcion: "+15 segundos en todos los contratos.", max: 3, costo: (n) => 100 + n * 120 }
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

function generarContrato(tipo, ocupados = []) {
    const t = TIPOS[tipo];
    const n = jugador.nivel;
    const ids = [...datos.nombre.keys()];
    const libres = ids.filter((id) => id !== BASE && !ocupados.includes(id));
    const c = {
        id: Math.random().toString(36).slice(2),
        tipo,
        monedas: Math.round(t.monedas * (1 + 0.15 * (n - 1))),
        xp: Math.round(t.xp * (1 + 0.1 * (n - 1))),
        tiempo: t.tiempo + 15 * jugador.mejoras.reloj,
        dificultad: Math.min(3, 1 + Math.floor((n - 1) / 2)),
        def: { tipo: tipo === "envio" ? "viaje" : tipo }
    };
    if (tipo === "envio" || tipo === "segura") {
        let par = parLejano();
        for (let i = 0; i < 30 && !libres.includes(par[0]); i++) par = parLejano();
        const [o, d] = par;
        c.origen = o;
        if (tipo === "envio") Object.assign(c.def, { origen: o, destino: d, margen: Math.max(1.08, 1.45 - 0.06 * (n - 1)) + 0.1 * jugador.mejoras.tanque });
        else Object.assign(c.def, { origen: o, destino: d, holgura: 1.18 + 0.06 * jugador.mejoras.motor });
        c.resumen = `${nombre(o)} → ${nombre(d)}`;
    } else if (tipo === "carga") {
        c.origen = unoDe(libres.length ? libres : ids);
        const k = Math.min(7, 3 + Math.ceil(n / 2));
        const lotes = mezclar(CATALOGO).slice(0, k).map((nom) => {
            const peso = 2 + azar(8);
            return [nom, peso, peso * (7 + azar(9)) + azar(6)];
        });
        const total = lotes.reduce((s, l) => s + l[1], 0);
        const capacidad = Math.max(Math.max(...lotes.map((l) => l[1])) + 1, Math.round(total * 0.48)) + 2 * jugador.mejoras.bodega;
        Object.assign(c.def, { capacidad, lotes });
        c.resumen = `${k} minerales en ${nombre(c.origen)}`;
    } else if (tipo === "reparto") {
        c.origen = unoDe(libres.length ? libres : ids);
        const k = Math.min(ids.length - 1, 5, 2 + Math.ceil(n / 3));
        Object.assign(c.def, { base: c.origen, paradas: mezclar(ids.filter((id) => id !== c.origen)).slice(0, k) });
        c.resumen = `${k} entregas desde ${nombre(c.origen)}`;
    } else {
        c.origen = unoDe(libres.length ? libres : ids);
        c.resumen = `Comunicar las ${ids.length} estaciones`;
    }
    return c;
}

let contratos = [];

function nuevoContrato(evitar = []) {
    const disponibles = tiposDisponibles();
    const preferidos = disponibles.filter((t) => !evitar.includes(t));
    return generarContrato(unoDe(preferidos.length ? preferidos : disponibles), contratos.map((c) => c.origen));
}
function llenarTablero() { while (contratos.length < 3) contratos.push(nuevoContrato(contratos.map((c) => c.tipo))); }
function renovarContratos() { contratos = []; llenarTablero(); }

/* =============================== Mundo 3D =============================== */

const TINTA = "#170f3a";
const ALTURAS = { SOL: 0, ALPHA: 10, SIRIUS: -8, VEGA: -14, KEPLER: 6, ORION: 14, NOVA: -6, CITADEL: 4 };

function crearMundo() {
    const lienzo = $("lienzo");
    const renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const escena = new THREE.Scene();
    escena.background = new THREE.Color("#1d1052");
    escena.fog = new THREE.Fog("#1d1052", 220, 620);
    const camara = new THREE.PerspectiveCamera(62, 1, 0.5, 3000);
    escena.add(new THREE.HemisphereLight("#dfe4ff", "#41197a", 1.15));
    const luz = new THREE.DirectionalLight("#fff3d6", 1.7);
    luz.position.set(60, 160, 50);
    escena.add(luz);

    // Sombreado "toon": tres tonos planos.
    const tonos = new THREE.DataTexture(new Uint8Array([70, 160, 255]), 3, 1, THREE.RedFormat);
    tonos.minFilter = tonos.magFilter = THREE.NearestFilter;
    tonos.needsUpdate = true;
    // El facetado low-poly sale de la geometría no indexada, no de flatShading.
    const toon = (color, { flatShading, ...extra } = {}) => new THREE.MeshToonMaterial({ color, gradientMap: tonos, ...extra });
    const materialContorno = new THREE.MeshBasicMaterial({ color: TINTA, side: THREE.BackSide });
    /** Contorno de dibujo animado: la misma malla agrandada, del lado de atrás y en negro. */
    function contorno(malla, escala = 1.08, geometria = null) {
        const borde = new THREE.Mesh(geometria || malla.geometry, materialContorno);
        if (!geometria) borde.scale.setScalar(escala);
        malla.add(borde);
        return malla;
    }

    /* ---------- Texturas dibujadas en canvas ---------- */
    function texturaCanvas(ancho, alto, dibujar) {
        const c = document.createElement("canvas");
        c.width = ancho; c.height = alto;
        dibujar(c.getContext("2d"), ancho, alto);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }
    function etiqueta(texto, { tam = 44, color = "#ffffff", fondo = null, alto = 0.04 } = {}) {
        const fuente = `${tam}px "Lilita One", "Arial Rounded MT Bold", sans-serif`;
        const medir = document.createElement("canvas").getContext("2d");
        medir.font = fuente;
        const ancho = Math.ceil(medir.measureText(texto).width + tam * 1.2);
        const h = Math.ceil(tam * 1.7);
        const tex = texturaCanvas(ancho, h, (g, w) => {
            g.font = fuente; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
            if (fondo) {
                g.fillStyle = fondo; g.strokeStyle = TINTA; g.lineWidth = 7;
                g.beginPath(); g.roundRect(5, 5, w - 10, h - 10, h / 2.6); g.fill(); g.stroke();
            }
            g.lineWidth = tam * 0.24; g.strokeStyle = TINTA; g.strokeText(texto, w / 2, h / 2 + 2);
            g.fillStyle = color; g.fillText(texto, w / 2, h / 2 + 2);
        });
        // Tamaño constante en pantalla: se lee igual de cerca que de lejos.
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true, fog: false, sizeAttenuation: false }));
        s.scale.set(alto * ancho / h, alto, 1);
        s.renderOrder = 5;
        return s;
    }
    function insignia(emoji, color) {
        const tex = texturaCanvas(128, 128, (g) => {
            g.fillStyle = color; g.strokeStyle = TINTA; g.lineWidth = 9;
            g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.fill(); g.stroke();
            g.fillStyle = "rgba(255,255,255,0.35)"; g.beginPath(); g.ellipse(52, 42, 26, 14, -0.5, 0, Math.PI * 2); g.fill();
            g.font = "64px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(emoji, 64, 70);
        });
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true, fog: false, sizeAttenuation: false }));
        s.scale.set(0.07, 0.07, 1);
        s.renderOrder = 6;
        return s;
    }
    const halo = (color) => texturaCanvas(128, 128, (g) => {
        const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        r.addColorStop(0, color); r.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    });

    /* ---------- Cielo: estrellas y nebulosas ---------- */
    {
        const n = 2400, posiciones = new Float32Array(n * 3), colores = new Float32Array(n * 3);
        const paleta = ["#ffffff", "#cfe0ff", "#ffe7a8", "#ffc3ea", "#a8fff4"].map((c) => new THREE.Color(c));
        const v = new THREE.Vector3();
        for (let i = 0; i < n; i++) {
            v.randomDirection().multiplyScalar(800 + Math.random() * 600);
            posiciones.set([v.x, v.y, v.z], i * 3);
            const c = unoDe(paleta);
            colores.set([c.r, c.g, c.b], i * 3);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(posiciones, 3));
        geo.setAttribute("color", new THREE.BufferAttribute(colores, 3));
        escena.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 2.4, sizeAttenuation: false, vertexColors: true, fog: false })));
        const nebulosas = [["rgba(255,92,214,0.9)", -500, 120, -600, 900], ["rgba(80,200,255,0.8)", 650, -80, -300, 800],
            ["rgba(140,90,255,0.9)", 0, -260, 500, 1000], ["rgba(255,180,80,0.6)", 300, 300, 650, 600]];
        for (const [color, x, y, z, s] of nebulosas) {
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo(color), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.45, fog: false }));
            sprite.position.set(x, y, z);
            sprite.scale.set(s, s, 1);
            escena.add(sprite);
        }
    }

    /* ---------- Planetas ---------- */
    const { estaciones, rutas } = datos.grafo;
    const planetas = new Map();
    estaciones.forEach((e, i) => {
        const [x, y] = posicionDe(e.id, i, estaciones.length);
        const pos = new THREE.Vector3((x - 400) * 0.58, ALTURAS[e.id] ?? ((i * 7) % 24) - 12, (y - 270) * 0.58);
        const [, color, sombra, anillo] = PLANETAS[e.id] || ["#fff", PALETA_EXTRA[i % PALETA_EXTRA.length], "#222"];
        const radio = e.id === BASE ? 10 : 6.5 + (i % 3) * 0.8;
        const grupo = new THREE.Group();
        grupo.position.copy(pos);

        // Esfera low-poly con relieve; el ruido depende de la posición, así no se abren grietas.
        const geo = new THREE.IcosahedronGeometry(radio, 2);
        const p = geo.attributes.position;
        const v = new THREE.Vector3();
        for (let k = 0; k < p.count; k++) {
            v.fromBufferAttribute(p, k);
            const n = 1 + 0.07 * Math.sin(v.x * 1.3 + i) * Math.cos(v.y * 1.1 - i) * Math.sin(v.z * 0.9 + 2 * i);
            v.multiplyScalar(n);
            p.setXYZ(k, v.x, v.y, v.z);
        }
        geo.computeVertexNormals();
        // Franjas de color por cara (luz arriba, sombra abajo) para el look low-poly.
        const [luzColor] = PLANETAS[e.id] || ["#ffffff"];
        const tonosCara = [new THREE.Color(luzColor), new THREE.Color(color), new THREE.Color(sombra)];
        const colores = new Float32Array(p.count * 3);
        for (let k = 0; k < p.count; k += 3) {
            const y = (p.getY(k) + p.getY(k + 1) + p.getY(k + 2)) / 3 / radio;
            const banda = Math.sin(y * 5 + i) > 0.55 ? 0 : y < -0.45 ? 2 : 1;
            for (let j = 0; j < 3; j++) colores.set([tonosCara[banda].r, tonosCara[banda].g, tonosCara[banda].b], (k + j) * 3);
        }
        geo.setAttribute("color", new THREE.BufferAttribute(colores, 3));
        const material = toon("#ffffff", e.id === BASE ? { vertexColors: true, emissive: "#ff9d00", emissiveIntensity: 0.45 } : { vertexColors: true });
        const cuerpo = contorno(new THREE.Mesh(geo, material), 1.07);
        grupo.add(cuerpo);
        if (anillo) {
            const aro = new THREE.Mesh(new THREE.TorusGeometry(radio * 1.75, radio * 0.12, 4, 40), toon(anillo, { flatShading: true }));
            contorno(aro, 1, new THREE.TorusGeometry(radio * 1.75, radio * 0.18, 4, 40));
            aro.rotation.x = Math.PI / 2.3;
            aro.scale.z = 0.4;
            grupo.add(aro);
        }
        if (e.id === BASE) {
            const brillo = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo("rgba(255,190,60,1)"), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
            brillo.scale.set(radio * 6, radio * 6, 1);
            grupo.add(brillo);
            const luzSol = new THREE.PointLight("#ffcf6b", 1.2, 260, 1.2);
            grupo.add(luzSol);
        }
        const nombreSprite = etiqueta(e.nombre, { alto: 0.042 });
        nombreSprite.position.y = radio + 4.2;
        grupo.add(nombreSprite);
        escena.add(grupo);
        planetas.set(e.id, { id: e.id, grupo, cuerpo, radio, pos });
    });

    /* ---------- Carriles hiperespaciales ---------- */
    const ESTILOS = {
        normal: ["#c4ccff", 0.22, 1], disponible: ["#6ff3ff", 0.85, 1.25], usado: ["#ffd23f", 1, 1.6],
        solucion: ["#9cf55e", 1, 1.6], alerta: ["#ff3b4a", 1, 1.8], baliza: ["#9cf55e", 1, 1.6]
    };
    const carriles = new Map();
    for (const r of rutas) {
        const a = planetas.get(r.origen).pos, b = planetas.get(r.destino).pos;
        const medio = a.clone().add(b).multiplyScalar(0.5);
        medio.y += a.distanceTo(b) * 0.12;
        const curva = new THREE.QuadraticBezierCurve3(a.clone(), medio, b.clone());
        const material = new THREE.MeshBasicMaterial({ color: ESTILOS.normal[0], transparent: true, opacity: ESTILOS.normal[1], depthWrite: false });
        const malla = new THREE.Mesh(new THREE.TubeGeometry(curva, 48, 0.45, 6), material);
        escena.add(malla);
        const costo = etiqueta(String(r.costoCA), { color: "#241a52", fondo: "#ffffff", alto: 0.04 });
        costo.position.copy(curva.getPoint(0.5)).add(new THREE.Vector3(0, 2.5, 0));
        escena.add(costo);
        carriles.set(claveRuta(r.origen, r.destino), { a: r.origen, b: r.destino, costo: r.costoCA, curva, malla, material, estado: "normal" });
    }
    function estilo(lane, estado) {
        lane.estado = estado;
        const [color, opacidad, grosor] = ESTILOS[estado];
        lane.material.color.set(color);
        lane.material.opacity = opacidad;
        lane.malla.scale.setScalar(1); // la escala del tubo se simula con la opacidad; el grosor se marca con un segundo tubo
        if (lane.grueso) { lane.grueso.removeFromParent(); lane.grueso.geometry.dispose(); lane.grueso.material.dispose(); }
        lane.grueso = null;
        if (grosor > 1.2) {
            lane.grueso = new THREE.Mesh(new THREE.TubeGeometry(lane.curva, 48, 0.45 * grosor, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false }));
            escena.add(lane.grueso);
        }
    }
    /** Punto del carril a una fracción t medida desde la estación "desde". */
    const puntoDesde = (lane, desde, t) => lane.curva.getPoint(lane.a === desde ? t : 1 - t);

    /* ---------- Nave ---------- */
    const nave = new THREE.Group();
    const casco = contorno(new THREE.Mesh(new THREE.ConeGeometry(1.4, 5.2, 6), toon("#f4f6ff", { flatShading: true })), 1.14);
    casco.rotation.x = Math.PI / 2;
    const cabina = contorno(new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 0), toon("#6ff3ff", { flatShading: true, emissive: "#1d8fb8", emissiveIntensity: 0.4 })), 1.15);
    cabina.position.set(0, 0.75, 0.5);
    const alas = contorno(new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.3, 1.9), toon("#ff6fb8", { flatShading: true })), 1.1);
    alas.position.set(0, -0.1, -0.9);
    const aleta = contorno(new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, 1.3), toon("#ffd23f", { flatShading: true })), 1.15);
    aleta.position.set(0, 1, -1.7);
    const motor = contorno(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 0.9, 8), toon("#5b3bd1", { flatShading: true })), 1.12);
    motor.rotation.x = Math.PI / 2;
    motor.position.z = -2.7;
    const llama = new THREE.Mesh(new THREE.ConeGeometry(0.65, 2.6, 8), new THREE.MeshBasicMaterial({ color: "#ffb21f", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    llama.rotation.x = -Math.PI / 2;
    llama.position.z = -4.3;
    const brilloMotor = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo("rgba(255,170,40,1)"), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    brilloMotor.position.z = -3.6;
    brilloMotor.scale.set(4, 4, 1);
    const cuerpoNave = new THREE.Group();
    cuerpoNave.add(casco, cabina, alas, aleta, motor, llama, brilloMotor);
    nave.add(cuerpoNave);
    escena.add(nave);
    // Flecha que apunta al destino fijado
    const flecha = contorno(new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.6, 4), toon("#ffd23f", { flatShading: true, emissive: "#ff9d00", emissiveIntensity: 0.5 })), 1.18);
    flecha.visible = false;
    escena.add(flecha);

    const estado = {
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, inclinacion: 0, empuje: 0,
        saltando: false, temblor: 0, enfriamiento: 0, ancla: null, rumbo: null, vistaMapa: false, fov: 62
    };

    /* ---------- Anillos de salto y balizas ---------- */
    let anillos = [];
    function crearAnillo(color, radio = 4.2) {
        const g = new THREE.Group();
        const toro = new THREE.Mesh(new THREE.TorusGeometry(radio, 0.6, 6, 28), toon(color, { flatShading: true, emissive: color, emissiveIntensity: 0.45 }));
        contorno(toro, 1, new THREE.TorusGeometry(radio, 0.85, 6, 28));
        const disco = new THREE.Mesh(new THREE.CircleGeometry(radio - 0.3, 28), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }));
        g.add(toro, disco);
        g.userData = { toro, disco, radio };
        return g;
    }
    function quitarAnillos() { for (const a of anillos) { escena.remove(a.grupo); if (a.extra) escena.remove(a.extra); } anillos = []; }
    /** Anillos de salto alrededor de "desde", uno por carril hacia cada destino. */
    function puertas(desde, destinos = [], alCruzar = null) {
        quitarAnillos();
        if (!desde) return;
        const p = planetas.get(desde);
        for (const d of destinos) {
            const lane = carriles.get(claveRuta(desde, d.id));
            let t = 0;
            while (t < 0.5 && puntoDesde(lane, desde, t).distanceTo(p.pos) < p.radio + 13) t += 0.005;
            const grupo = crearAnillo("#6ff3ff");
            grupo.position.copy(puntoDesde(lane, desde, t));
            grupo.lookAt(puntoDesde(lane, desde, t + 0.03));
            const texto = etiqueta(`${nombre(d.id)} · ${d.costo} CA`, { color: "#ffffff", fondo: "#3358d6", alto: 0.042 });
            texto.position.set(0, 0, 0);
            const contenedor = new THREE.Group();
            contenedor.position.copy(grupo.position);
            texto.position.y = 6.4;
            contenedor.add(texto);
            escena.add(grupo, contenedor);
            anillos.push({ grupo, extra: contenedor, radio: 4.8, alCruzar: () => alCruzar(d.id) });
        }
    }
    /** Un anillo en el medio de cada carril (modo red de balizas). */
    function balizas(alCruzar) {
        quitarAnillos();
        for (const lane of carriles.values()) {
            const grupo = crearAnillo("#ffd23f", 3.6);
            grupo.position.copy(lane.curva.getPoint(0.5));
            grupo.lookAt(lane.curva.getPoint(0.53));
            escena.add(grupo);
            anillos.push({ grupo, radio: 4.4, clave: claveRuta(lane.a, lane.b), alCruzar: () => alCruzar(lane.a, lane.b) });
        }
    }
    function colorBaliza(clave, activa) {
        const a = anillos.find((x) => x.clave === clave);
        if (!a) return;
        const color = activa ? "#9cf55e" : "#ffd23f";
        a.grupo.userData.toro.material.color.set(color);
        a.grupo.userData.toro.material.emissive.set(color);
        a.grupo.userData.disco.material.color.set(color);
    }

    /* ---------- Marcadores (haz de luz + insignia) ---------- */
    const marcas = new Map(); // grupo -> [objetos]
    function marcar(id, emoji, color, grupoMarca = "mision") {
        const p = planetas.get(id);
        const g = new THREE.Group();
        g.position.copy(p.pos);
        const haz = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 90, 10, 1, true),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
        haz.position.y = 45 + p.radio;
        const icono = insignia(emoji, color);
        icono.position.y = p.radio + 10;
        g.add(haz, icono);
        g.userData.icono = icono;
        g.userData.base = p.radio + 10;
        escena.add(g);
        if (!marcas.has(grupoMarca)) marcas.set(grupoMarca, []);
        marcas.get(grupoMarca).push(g);
    }
    function quitarMarcas(grupoMarca) {
        for (const g of marcas.get(grupoMarca) || []) escena.remove(g);
        marcas.delete(grupoMarca);
    }

    /* ---------- Entrada ---------- */
    const teclas = new Set();
    const TECLAS_JUEGO = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyC", "ShiftLeft", "ShiftRight"];
    const hayModal = () => !!document.querySelector(".modal:not([hidden])");
    addEventListener("keydown", (e) => {
        if (e.target.closest && e.target.closest("input, textarea")) return;
        if (TECLAS_JUEGO.includes(e.code)) {
            e.preventDefault();
            // Que Espacio no "apriete" el último botón tocado.
            if (document.activeElement?.tagName === "BUTTON" && !hayModal()) document.activeElement.blur();
        }
        if (hayModal()) return;
        teclas.add(e.code);
        if (e.code === "KeyE" && !e.repeat) api.alInteractuar?.();
        if (e.code === "KeyZ" && !e.repeat) api.alDeshacer?.();
        if (e.code === "KeyM" && !e.repeat) api.alternarMapa();
    });
    addEventListener("keyup", (e) => teclas.delete(e.code));
    addEventListener("blur", () => teclas.clear());
    for (const b of document.querySelectorAll("#pad [data-tecla]")) {
        const tecla = b.dataset.tecla;
        const soltar = () => teclas.delete(tecla);
        b.addEventListener("pointerdown", (e) => { e.preventDefault(); teclas.add(tecla); });
        b.addEventListener("pointerup", soltar);
        b.addEventListener("pointerleave", soltar);
        b.addEventListener("pointercancel", soltar);
    }

    /* ---------- Simulación ---------- */
    const adelante = new THREE.Vector3(), lateral = new THREE.Vector3(), aux = new THREE.Vector3();
    let cercano = null;

    function mover(dt) {
        const bloqueado = hayModal() || estado.vistaMapa;
        const k = (c) => !bloqueado && teclas.has(c);
        const giro = (k("KeyA") || k("ArrowLeft") ? 1 : 0) - (k("KeyD") || k("ArrowRight") ? 1 : 0);
        const empuje = k("KeyW") || k("ArrowUp") ? 1 : 0;
        const freno = k("KeyS") || k("ArrowDown");
        const vertical = (k("Space") ? 1 : 0) - (k("KeyC") ? 1 : 0);
        const turbo = k("ShiftLeft") || k("ShiftRight");

        estado.yaw += giro * 2.1 * dt;
        adelante.set(Math.sin(estado.yaw), 0, Math.cos(estado.yaw));
        lateral.set(adelante.z, 0, -adelante.x);
        estado.vel.addScaledVector(adelante, empuje * 42 * (turbo ? 1.9 : 1) * dt);
        estado.vel.y += vertical * 34 * dt;
        if (freno) estado.vel.multiplyScalar(Math.exp(-3.2 * dt));
        estado.vel.multiplyScalar(Math.exp(-0.85 * dt));
        // Derrape corto: la nave "agarra" la dirección en la que apunta.
        estado.vel.addScaledVector(lateral, -estado.vel.dot(lateral) * (1 - Math.exp(-3.5 * dt)));
        estado.vel.y *= Math.exp(-1.6 * dt);
        const maximo = turbo ? 78 : 48;
        if (estado.vel.length() > maximo) estado.vel.setLength(maximo);
        estado.pos.addScaledVector(estado.vel, dt);

        // Límites: alrededor del planeta anclado o de la galaxia entera.
        const centro = estado.ancla ? planetas.get(estado.ancla).pos : aux.set(0, 0, 0);
        const limite = estado.ancla ? planetas.get(estado.ancla).radio + 26 : 280;
        const desde = estado.pos.clone().sub(centro);
        if (desde.length() > limite) {
            desde.setLength(limite);
            estado.pos.copy(centro).add(desde);
            const n = desde.normalize();
            const v = estado.vel.dot(n);
            if (v > 0) estado.vel.addScaledVector(n, -v * 1.4);
        }
        estado.pos.y = Math.max(-90, Math.min(90, estado.pos.y));
        // Choque con planetas
        for (const p of planetas.values()) {
            const d = estado.pos.clone().sub(p.pos);
            const minimo = p.radio + 2.6;
            if (d.length() < minimo) {
                d.setLength(minimo);
                estado.pos.copy(p.pos).add(d);
                const n = d.normalize();
                const v = estado.vel.dot(n);
                if (v < 0) estado.vel.addScaledVector(n, -v * 1.5);
            }
        }
        // Anillos
        estado.enfriamiento = Math.max(0, estado.enfriamiento - dt);
        if (estado.enfriamiento === 0) {
            for (const a of anillos) {
                if (estado.pos.distanceTo(a.grupo.position) < a.radio) {
                    estado.enfriamiento = 1.2;
                    a.alCruzar();
                    break;
                }
            }
        }
        // Planeta cercano (para aterrizar)
        let nuevo = null;
        for (const p of planetas.values()) if (estado.pos.distanceTo(p.pos) < p.radio + 18) nuevo = p.id;
        if (nuevo !== cercano) { cercano = nuevo; api.alAcercarse?.(cercano); }

        estado.empuje += ((empuje ? (turbo ? 1.6 : 1) : 0.15) - estado.empuje) * (1 - Math.exp(-8 * dt));
        estado.inclinacion += (giro * 0.55 - estado.inclinacion) * (1 - Math.exp(-6 * dt));
    }

    function actualizarNave(t) {
        nave.position.copy(estado.pos);
        if (estado.temblor > 0) nave.position.add(aux.set((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, 0));
        nave.rotation.set(0, estado.yaw, 0);
        cuerpoNave.rotation.set(-THREE.MathUtils.clamp(estado.vel.y * 0.03, -0.5, 0.5), 0, -estado.inclinacion);
        const parpadeo = 0.85 + Math.sin(t * 0.05) * 0.15;
        llama.scale.set(1, (0.35 + estado.empuje) * parpadeo, 1);
        llama.visible = estado.temblor <= 0;
        brilloMotor.material.opacity = 0.4 + estado.empuje * 0.5;
        // Flecha de rumbo
        if (estado.rumbo && !estado.saltando) {
            const destino = planetas.get(estado.rumbo).pos;
            flecha.visible = estado.pos.distanceTo(destino) > planetas.get(estado.rumbo).radio + 20;
            flecha.position.copy(estado.pos).add(aux.set(0, 4.2, 0));
            flecha.lookAt(destino);
            flecha.rotateX(Math.PI / 2);
        } else flecha.visible = false;
    }

    function actualizarCamara(dt) {
        let deseo, mirar;
        if (estado.vistaMapa) {
            deseo = aux.set(0, 300, 210);
            mirar = new THREE.Vector3(0, 0, 10);
        } else {
            adelante.set(Math.sin(estado.yaw), 0, Math.cos(estado.yaw));
            deseo = estado.pos.clone().addScaledVector(adelante, -17).add(new THREE.Vector3(0, 6.5, 0));
            mirar = estado.pos.clone().addScaledVector(adelante, 8).add(new THREE.Vector3(0, 1.5, 0));
        }
        const suave = 1 - Math.exp(-(estado.vistaMapa ? 2.5 : 5) * dt);
        camara.position.lerp(deseo, suave);
        if (!camara.userData.mirar) camara.userData.mirar = mirar.clone();
        camara.userData.mirar.lerp(mirar, suave);
        camara.lookAt(camara.userData.mirar);
        const fovObjetivo = estado.saltando ? 92 : 62 + estado.vel.length() * 0.18;
        estado.fov += (fovObjetivo - estado.fov) * (1 - Math.exp(-4 * dt));
        camara.fov = estado.fov;
        camara.updateProjectionMatrix();
    }

    function animar(dt, t) {
        for (const p of planetas.values()) p.cuerpo.rotation.y += dt * 0.15;
        for (const a of anillos) a.grupo.userData.toro.rotation.z += dt * 1.4;
        const pulso = 0.6 + 0.3 * Math.sin(t * 0.006);
        for (const lane of carriles.values()) if (lane.estado === "disponible") lane.material.opacity = pulso;
        for (const lista of marcas.values()) for (const g of lista) g.userData.icono.position.y = g.userData.base + Math.sin(t * 0.003 + g.position.x) * 1.2;
        estado.temblor = Math.max(0, estado.temblor - dt);
    }

    function ajustar() {
        const w = innerWidth, h = innerHeight;
        renderer.setSize(w, h, false);
        camara.aspect = w / h;
        camara.updateProjectionMatrix();
    }
    addEventListener("resize", ajustar);
    ajustar();

    let ultimo = performance.now();
    function cuadro(t) {
        const dt = Math.min(0.05, (t - ultimo) / 1000);
        ultimo = t;
        if (!estado.saltando) mover(dt);
        actualizarNave(t);
        actualizarCamara(dt);
        animar(dt, t);
        renderer.render(escena, camara);
        requestAnimationFrame(cuadro);
    }

    const api = {
        alInteractuar: null, alAcercarse: null, alDeshacer: null,
        get cercano() { return cercano; },
        /**
         * Deja la nave quieta cerca de un planeta, mirándolo (así se ven sus anillos de salto).
         * Si viene de "desde", aparece del lado opuesto, como si hubiera seguido de largo.
         */
        colocarNave(id, desde = null) {
            const p = planetas.get(id);
            const dir = desde
                ? p.pos.clone().sub(planetas.get(desde).pos).setY(0).normalize()
                : p.pos.clone().setY(0).normalize().negate();
            if (dir.lengthSq() < 0.5) dir.set(0, 0, 1);
            estado.pos.copy(p.pos).addScaledVector(dir, p.radio + 21).add(new THREE.Vector3(0, 5, 0));
            estado.yaw = Math.atan2(-dir.x, -dir.z);
            estado.vel.set(0, 0, 0);
            estado.enfriamiento = 1.2;
        },
        _depurar: { estado, anillos: () => anillos, planetas },
        anclar(id) { estado.ancla = id; },
        rumbo(id) { estado.rumbo = id; },
        carril(a, b, estadoCarril) { const lane = carriles.get(claveRuta(a, b)); if (lane) estilo(lane, estadoCarril); },
        limpiarCarriles() { for (const lane of carriles.values()) if (lane.estado !== "normal") estilo(lane, "normal"); },
        puertas, balizas, colorBaliza, quitarAnillos, marcar, quitarMarcas,
        averiar() {
            estado.temblor = 0.9;
            const d = $("destello");
            d.classList.remove("destello--rojo"); void d.offsetWidth; d.classList.add("destello--rojo");
        },
        alternarMapa(forzar) {
            estado.vistaMapa = forzar ?? !estado.vistaMapa;
            $("btnMapa").setAttribute("aria-pressed", String(estado.vistaMapa));
            document.body.classList.toggle("vista-mapa", estado.vistaMapa);
        },
        /** Salto hiperespacial por el carril a→b; la promesa termina al llegar. */
        saltar(a, b) {
            const lane = carriles.get(claveRuta(a, b));
            quitarAnillos();
            const d = $("destello");
            d.classList.remove("destello--salto"); void d.offsetWidth; d.classList.add("destello--salto");
            if (sinAnimacion) { api.colocarNave(b, a); return Promise.resolve(); }
            estado.saltando = true;
            const duracion = 1.1 + lane.costo * 0.025;
            const inicio = performance.now();
            return new Promise((fin) => {
                const paso = (t) => {
                    const p = Math.min(1, (t - inicio) / 1000 / duracion);
                    const s = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
                    const punto = puntoDesde(lane, a, s);
                    const siguiente = puntoDesde(lane, a, Math.min(1, s + 0.01));
                    estado.pos.copy(punto);
                    if (siguiente.distanceToSquared(punto) > 1e-6) estado.yaw = Math.atan2(siguiente.x - punto.x, siguiente.z - punto.z);
                    estado.empuje = 2;
                    if (p < 1) return requestAnimationFrame(paso);
                    estado.saltando = false;
                    api.colocarNave(b, a);
                    fin();
                };
                requestAnimationFrame(paso);
            });
        },
        limpiarMision() {
            quitarAnillos();
            quitarMarcas("mision");
            api.limpiarCarriles();
            estado.ancla = null;
            estado.rumbo = null;
            api.alternarMapa(false);
        },
        arrancar() { requestAnimationFrame(cuadro); }
    };
    api.colocarNave(BASE);
    camara.position.copy(estado.pos).add(new THREE.Vector3(0, 40, -60));
    return api;
}

let mundo = null;

/* =============================== Misiones 3D =============================== */

/** Envío urgente (Dijkstra) y ruta segura (Backtracking): saltar de carril en carril hasta el destino. */
function misionViaje(def) {
    const conLimites = def.tipo === "segura";
    let camino, gastado, tanque, optimo, rutasValidas, metricas;
    let ocupado = false;
    const actual = () => camino[camino.length - 1];
    const saltos = () => camino.length - 1;
    const disponibles = () => (actual() === def.destino ? [] : datos.vecinos.get(actual()).filter((v) => !camino.includes(v.id)));

    function refrescar() {
        mundo.limpiarCarriles();
        for (let i = 0; i + 1 < camino.length; i++) mundo.carril(camino[i], camino[i + 1], "usado");
        if (ocupado) mundo.puertas(null);
        else {
            for (const v of disponibles()) mundo.carril(actual(), v.id, "disponible");
            mundo.puertas(actual(), disponibles(), saltar);
        }
        refrescarHud();
    }

    function solucion() {
        const ids = conLimites ? rutasValidas[0].caminoIds : optimo.caminoIds;
        mundo.limpiarCarriles();
        mundo.quitarAnillos();
        for (let i = 0; i + 1 < ids.length; i++) mundo.carril(ids[i], ids[i + 1], "solucion");
        mundo.alternarMapa(true);
    }

    async function saltar(id) {
        if (ocupado || mision?.terminada) return;
        ocupado = true;
        const desde = actual();
        camino.push(id);
        gastado += costoRuta(desde, id);
        sonido.salto();
        refrescar();
        await mundo.saltar(desde, id);
        mundo.anclar(id);
        ocupado = false;
        if (!mision || mision.terminada) return;

        const limite = conLimites ? def.maxCosto : tanque;
        const sinCombustible = gastado > limite;
        const sinSaltos = conLimites && saltos() > def.maxSaltos;
        if (sinCombustible || sinSaltos) {
            mundo.quitarAnillos();
            mundo.averiar();
            sonido.fallo();
            await esperar(800);
            return terminar({
                exito: false,
                titulo: sinCombustible ? "¡Tanque vacío!" : "¡Motores recalentados!",
                texto: sinCombustible
                    ? `Gastaste ${gastado} CA y el límite era ${limite}. La ruta verde de la solución es la más barata.`
                    : `Hiciste ${saltos()} saltos y los motores aguantan ${def.maxSaltos}.`,
                solucion
            });
        }
        if (id === def.destino) {
            mundo.quitarAnillos();
            const mejor = conLimites ? rutasValidas[0].costoTotal : optimo.consumoTotal;
            return terminar({
                exito: true,
                eficiencia: mejor / gastado,
                titulo: gastado === mejor ? "¡Ruta perfecta!" : "¡Llegaste!",
                texto: conLimites
                    ? `Había ${rutasValidas.length} rutas que cumplían los dos límites. El backtracking las encontró explorando ${metricas.nodosExploradosConPoda} nodos en lugar de ${metricas.nodosExploradosSinPoda}, gracias a la poda.`
                    : "Dijkstra encontró la ruta más barata expandiendo siempre la estación más cercana, con una cola de prioridad.",
                comparacion: [["Tu consumo", `${gastado} CA`, "jugador"], [conLimites ? "Mejor ruta válida" : "Dijkstra", `${mejor} CA`, "maquina"]],
                solucion
            });
        }
        refrescar();
    }

    return {
        objetivo: conLimites
            ? `Llevá la nave de ${nombre(def.origen)} a ${nombre(def.destino)} 🏁 con hasta ${def.maxCosto} CA y ${def.maxSaltos} saltos.`
            : `Llevá la nave de ${nombre(def.origen)} a ${nombre(def.destino)} 🏁 sin vaciar el tanque.`,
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
        montar() {
            camino = [def.origen];
            gastado = 0;
            mundo.colocarNave(def.origen);
            mundo.anclar(def.origen);
            mundo.marcar(def.destino, "🏁", "#ff5f73");
            mundo.rumbo(def.destino);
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
            if (ocupado) return "¡Saltando por el hiperespacio!";
            if (disponibles().length === 0) return "Sin salida: deshacé el último salto (↶ o Z).";
            if (camino.length === 1) return "Atravesá un anillo 💫 para saltar por ese carril. El número es el combustible que gasta. La flecha amarilla apunta al destino.";
            return "Seguí saltando hacia el 🏁. Si te equivocás, deshacé con Z.";
        },
        puedeDeshacer: () => !ocupado && camino.length > 1,
        deshacer() {
            const desde = camino.pop();
            gastado -= costoRuta(actual(), desde);
            mundo.colocarNave(actual(), desde);
            mundo.anclar(actual());
            refrescar();
        }
    };
}

/** Reparto múltiple (Branch & Bound): pasar por todas las paradas y volver a la base. */
function misionReparto(def) {
    let camino, optimo, tanque;
    let ocupado = false;
    const actual = () => camino[camino.length - 1];
    const gastado = () => camino.reduce((s, id, i) => (i ? s + costoRuta(camino[i - 1], id) : 0), 0);
    const entregadas = () => def.paradas.filter((id) => camino.includes(id)).sort((a, b) => camino.indexOf(a) - camino.indexOf(b));
    const disponibles = () => datos.vecinos.get(actual());

    function refrescar() {
        mundo.limpiarCarriles();
        for (let i = 0; i + 1 < camino.length; i++) mundo.carril(camino[i], camino[i + 1], "usado");
        mundo.quitarMarcas("mision");
        const hechas = entregadas();
        for (const id of def.paradas) mundo.marcar(id, hechas.includes(id) ? "✅" : "📦", hechas.includes(id) ? "#9cf55e" : "#ff6fd8");
        mundo.marcar(def.base, "🏠", "#ffd23f");
        const pendientes = def.paradas.filter((id) => !hechas.includes(id));
        mundo.rumbo(pendientes.length ? null : def.base);
        if (ocupado) mundo.puertas(null);
        else {
            for (const v of disponibles()) if (mundo) mundo.carril(actual(), v.id, camino.length > 1 && v.id === camino[camino.length - 2] ? "usado" : "disponible");
            mundo.puertas(actual(), disponibles(), saltar);
        }
        refrescarHud();
    }

    function solucion() {
        mundo.limpiarCarriles();
        mundo.quitarAnillos();
        const ids = optimo.recorridoCompleto.map((n) => datos.idDe.get(n));
        for (let i = 0; i + 1 < ids.length; i++) mundo.carril(ids[i], ids[i + 1], "solucion");
        mundo.alternarMapa(true);
    }

    async function saltar(id) {
        if (ocupado || mision?.terminada) return;
        ocupado = true;
        const desde = actual();
        const antes = entregadas().length;
        camino.push(id);
        sonido.salto();
        refrescar();
        await mundo.saltar(desde, id);
        mundo.anclar(id);
        ocupado = false;
        if (!mision || mision.terminada) return;
        if (entregadas().length > antes) sonido.caja();
        const gasto = gastado();
        if (gasto > tanque) {
            mundo.quitarAnillos();
            mundo.averiar();
            sonido.fallo();
            await esperar(800);
            return terminar({ exito: false, titulo: "¡Tanque vacío!", texto: `Gastaste ${gasto} CA y el tanque tenía ${tanque}. Mirá el orden que eligió Branch & Bound.`, solucion });
        }
        if (id === def.base && entregadas().length === def.paradas.length) {
            mundo.quitarAnillos();
            const m = optimo.metricas;
            return terminar({
                exito: true,
                eficiencia: optimo.costoMinimoTotal / gasto,
                titulo: gasto === optimo.costoMinimoTotal ? "¡Reparto perfecto!" : "¡Entregas completas!",
                texto: `Branch & Bound probó ${numero(m.nodosGenerados)} de ${numero(m.nodosArbolCompleto)} recorridos posibles: descartó ramas enteras con una cota optimista (${m.podaEfectiva} de poda).`,
                comparacion: [["Tu recorrido", `${gasto} CA`, "jugador"], ["Branch & Bound", `${optimo.costoMinimoTotal} CA`, "maquina"]],
                solucion
            });
        }
        refrescar();
    }

    return {
        objetivo: `Pasá por los ${def.paradas.length} planetas con 📦 y volvé a ${nombre(def.base)} 🏠 gastando lo menos posible.`,
        async preparar() {
            optimo = await enviarJson(`/api/logistica/reparto-optimo?origen=${def.base}`, def.paradas);
            tanque = Math.ceil(optimo.costoMinimoTotal * (1.45 + 0.1 * jugador.mejoras.tanque));
        },
        montar() {
            camino = [def.base];
            mundo.colocarNave(def.base);
            mundo.anclar(def.base);
            refrescar();
        },
        indicadores() {
            const resto = Math.max(0, tanque - gastado());
            return [
                { nombre: "Entregas", valor: `${entregadas().length} / ${def.paradas.length}`, barra: entregadas().length / def.paradas.length, ok: entregadas().length === def.paradas.length },
                { nombre: "Combustible", valor: `${resto} / ${tanque} CA`, barra: resto / tanque, bajo: resto / tanque < 0.25 }
            ];
        },
        ayuda() {
            if (ocupado) return "¡Saltando por el hiperespacio!";
            if (entregadas().length === def.paradas.length) return "¡Todo entregado! Volvé a la base 🏠 (seguí la flecha amarilla).";
            return "Atravesá anillos 💫 para saltar entre planetas. Pasá por todos los 📦 en el orden que quieras.";
        },
        puedeDeshacer: () => !ocupado && camino.length > 1,
        deshacer() {
            const desde = camino.pop();
            mundo.colocarNave(actual(), desde);
            mundo.anclar(actual());
            refrescar();
        }
    };
}

/** Red de balizas (Kruskal): vuelo libre, atravesar el anillo del medio de un carril tiende una baliza. */
function misionRed() {
    const ids = () => [...datos.nombre.keys()];
    let elegidos = [];
    let cerrado = false;
    let ayudaExtra = null;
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
        mundo.limpiarCarriles();
        for (const c of elegidos) { const [a, b] = c.split("|"); mundo.carril(a, b, "baliza"); }
        refrescarHud();
    }
    async function elegir(a, b) {
        if (cerrado || mision?.terminada) return;
        const clave = claveRuta(a, b);
        if (elegidos.includes(clave)) {
            elegidos = elegidos.filter((c) => c !== clave);
            mundo.colorBaliza(clave, false);
            sonido.clic();
            ayudaExtra = null;
            return refrescar();
        }
        if (conectados(a, b)) {
            sonido.error();
            mundo.carril(a, b, "alerta");
            ayudaExtra = `${nombre(a)} y ${nombre(b)} ya están comunicadas: esa baliza cerraría un ciclo.`;
            refrescarHud();
            await esperar(700);
            return refrescar();
        }
        ayudaExtra = null;
        elegidos = [...elegidos, clave];
        mundo.colorBaliza(clave, true);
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
            mundo.quitarAnillos();
            terminar({
                exito: true,
                eficiencia: r.costoTotalMST / mio,
                titulo: mio === r.costoTotalMST ? "¡Red perfecta!" : "¡Red conectada!",
                texto: "Kruskal ordena los carriles del más barato al más caro y tiende cada uno salvo que cierre un ciclo (lo detecta con Union-Find).",
                comparacion: [["Tu red", `${mio} CA`, "jugador"], ["Kruskal", `${r.costoTotalMST} CA`, "maquina"]],
                solucion() {
                    mundo.limpiarCarriles();
                    for (const arista of r.aristasSeleccionadas) mundo.carril(datos.idDe.get(arista.origen), datos.idDe.get(arista.destino), "solucion");
                    mundo.alternarMapa(true);
                }
            });
        }
    }
    return {
        objetivo: `Tendé balizas en los carriles hasta comunicar las ${ids().length} estaciones, gastando lo menos posible.`,
        montar() {
            elegidos = [];
            mundo.anclar(null);
            mundo.rumbo(null);
            mundo.balizas(elegir);
            refrescar();
        },
        indicadores: () => [
            { nombre: "Balizas", valor: `${elegidos.length} / ${ids().length - 1}`, barra: elegidos.length / (ids().length - 1) },
            { nombre: "Costo de la red", valor: `${costo()} CA` }
        ],
        ayuda: () => ayudaExtra || (elegidos.length === 0
            ? `Volá hasta el anillo amarillo de un carril y atravesalo para tender una baliza. Con ${ids().length - 1} bien puestas quedan todas comunicadas. Usá M para ver el mapa.`
            : "Atravesá de nuevo un anillo verde para quitar esa baliza."),
        puedeDeshacer: () => !cerrado && elegidos.length > 0,
        deshacer() { const c = elegidos.pop(); mundo.colorBaliza(c, false); ayudaExtra = null; refrescar(); }
    };
}

/** Pedido de carga (Mochila 0/1): la bodega se abre al aterrizar. */
function misionCarga(def) {
    const base = nivelCarga(def);
    return {
        ...base,
        montar() {
            mundo.anclar(mision.contrato.origen);
            $("bodegaModal").hidden = false;
            base.montar($("bodegaContenido"));
        }
    };
}

const FABRICAS = { envio: misionViaje, segura: misionViaje, carga: misionCarga, reparto: misionReparto, red: misionRed };

/* =============================== Interfaz de vuelo libre =============================== */

function dibujarContratos() {
    pintarHud();
    if (!datos.grafo) return;
    llenarTablero();
    mundo.quitarMarcas("contratos");
    mundo.marcar(BASE, "🏠", "#ffd23f", "contratos");
    $("contratos").replaceChildren(...contratos.map((c, i) => {
        const t = TIPOS[c.tipo];
        mundo.marcar(c.origen, t.icono, t.color, "contratos");
        const tarjeta = crear("button", "contrato" + (rumboFijado === c.origen ? " contrato--fijado" : ""));
        tarjeta.type = "button";
        tarjeta.style.setProperty("--color-tipo", t.color);
        tarjeta.style.animationDelay = `${i * 0.08}s`;
        const cabeza = crear("span", "contrato__cabeza");
        cabeza.append(crear("span", "contrato__icono", t.icono), crear("span", "contrato__tipo", t.nombre), pips(c.dificultad, 3, "contrato__dificultad"));
        const premios = crear("span", "contrato__premios");
        premios.append(crear("span", "premio premio--moneda", `🪙 ${c.monedas}`), crear("span", "premio premio--xp", `⭐ ${c.xp}`), crear("span", "premio premio--tiempo", `⏱️ ${c.tiempo}s`));
        tarjeta.append(cabeza, crear("span", "contrato__resumen", c.resumen), crear("span", "contrato__lugar", `📍 ${nombre(c.origen)} · rival: ${t.algoritmo}`), premios);
        tarjeta.addEventListener("click", () => {
            sonido.clic();
            rumboFijado = rumboFijado === c.origen ? null : c.origen;
            mundo.rumbo(rumboFijado);
            dibujarContratos();
        });
        return tarjeta;
    }));
    const proximo = Object.entries(TIPOS).filter(([, t]) => t.desbloquea > jugador.nivel).sort((a, b) => a[1].desbloquea - b[1].desbloquea)[0];
    $("proximoDesbloqueo").hidden = !proximo;
    if (proximo) {
        const [, t] = proximo;
        $("proximoDesbloqueo").replaceChildren(crear("span", null, `🔒 Nivel ${t.desbloquea}: `), crear("strong", null, `${t.icono} ${t.nombre}`));
    }
}
let rumboFijado = null;

function accionCercana(id) {
    if (mision || !id) return null;
    if (id === BASE) return { texto: "Entrar a la Base Solar (hangar y bitácora)", hacer: abrirBase };
    const c = contratos.find((x) => x.origen === id);
    if (!c) return null;
    const t = TIPOS[c.tipo];
    return { texto: `Aceptar ${t.icono} ${t.nombre}: ${c.resumen}`, hacer: () => aceptarContrato(c) };
}
function pintarAccion() {
    const a = mundo ? accionCercana(mundo.cercano) : null;
    $("accion").hidden = !a;
    if (a) $("accionTexto").textContent = a.texto;
}

function abrirBase() {
    sonido.clic();
    abrirPestanaBase("pestHangar");
    $("base").hidden = false;
    $("btnCerrarBase").focus({ preventScroll: true });
}
function abrirPestanaBase(id) {
    for (const b of document.querySelectorAll(".pestanas__boton")) b.setAttribute("aria-selected", String(b.dataset.pestana === id));
    $("pestHangar").hidden = id !== "pestHangar";
    $("pestBitacora").hidden = id !== "pestBitacora";
    if (id === "pestHangar") dibujarHangar(); else dibujarBitacora();
}

function mostrarModo(modo) {
    const enMision = modo === "mision";
    $("panelContratos").hidden = enMision;
    $("hudMision").hidden = !enMision;
    $("pieMision").hidden = !enMision;
    document.body.classList.toggle("en-mision", enMision);
    pintarAccion();
}

/* =============================== Misión en curso =============================== */

let mision = null;
let subidaPendiente = null;

async function aceptarContrato(c) {
    sonido.clic();
    if (mision?.reloj) clearInterval(mision.reloj);
    mundo.limpiarMision();
    $("bodegaModal").hidden = true;
    const t = TIPOS[c.tipo];
    const m = { contrato: c, terminada: false, total: c.tiempo, restante: c.tiempo, pausado: true, reloj: null, controlador: null, resultado: null, viendoSolucion: false };
    mision = m;
    rumboFijado = null;
    mundo.rumbo(null);
    mundo.quitarMarcas("contratos");
    mostrarModo("mision");
    $("hudMision").style.setProperty("--color-tipo", t.color);
    $("misionTipo").textContent = `${t.icono} ${t.nombre}`;
    $("misionNombre").textContent = c.resumen;
    $("misionObjetivo").textContent = "Preparando el contrato…";
    $("indicadores").replaceChildren();
    $("burbujaTexto").textContent = "La computadora de a bordo está calculando…";
    $("btnDeshacer").disabled = true;
    $("btnOcultarSolucion").hidden = true;
    $("resultado").hidden = true;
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
    m.controlador.montar();
    refrescarHud();
    m.reloj = setInterval(tic, 250);
    if (!jugador.vistos[c.tipo]) abrirTutorial(); else m.pausado = false;
}

function salirDeMision() {
    if (mision?.reloj) clearInterval(mision.reloj);
    mision = null;
    for (const id of ["resultado", "tutorial", "bodegaModal"]) $(id).hidden = true;
    $("btnOcultarSolucion").hidden = true;
    mundo.limpiarMision();
    mostrarModo("libre");
    dibujarContratos();
    if (subidaPendiente) mostrarSubida(subidaPendiente);
    subidaPendiente = null;
}

function mostrarSubida(niveles) {
    $("subidaNivel").textContent = niveles[niveles.length - 1];
    const nuevos = Object.values(TIPOS).filter((t) => niveles.includes(t.desbloquea));
    $("subidaDesbloqueos").replaceChildren(...(nuevos.length
        ? nuevos.map((t) => {
            const d = crear("div", "desbloqueo");
            d.style.setProperty("--color-tipo", t.color);
            d.append(crear("span", "desbloqueo__icono", t.icono), crear("strong", null, `Nuevo contrato: ${t.nombre}`), crear("small", null, `Rival: ${t.algoritmo}`));
            return d;
        })
        : [crear("p", "desbloqueos__texto", "Los contratos ahora pagan más y son más difíciles.")]));
    renovarContratos();
    dibujarContratos();
    sonido.exito();
    $("subida").hidden = false;
    $("btnSubidaOk").focus({ preventScroll: true });
}

/* =============================== Inicio =============================== */

async function cargarDatos() {
    const estado = $("estadoCarga");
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
    } catch (e) {
        estado.className = "estado-carga estado-carga--error";
        estado.textContent = `No se pudo cargar la galaxia: ${e.message} Tocá acá para reintentar.`;
        estado.onclick = cargarDatos;
        return;
    }
    // Las etiquetas 3D se dibujan con la tipografía del juego: se espera a que cargue (con tope).
    await Promise.race([document.fonts.load('44px "Lilita One"'), esperar(2500)]).catch(() => {});
    try {
        mundo = crearMundo();
    } catch (e) {
        estado.className = "estado-carga estado-carga--error";
        estado.textContent = "Tu navegador no pudo iniciar los gráficos 3D (WebGL).";
        return;
    }
    mundo.alAcercarse = pintarAccion;
    mundo.alInteractuar = () => { const a = accionCercana(mundo.cercano); if (a) a.hacer(); };
    mundo.alDeshacer = () => {
        const c = mision?.controlador;
        if (c && !mision.terminada && c.puedeDeshacer()) { sonido.clic(); c.deshacer(); }
    };
    mundo.arrancar();
    $("pantallaCarga").classList.add("pantalla-carga--fuera");
    setTimeout(() => { $("pantallaCarga").hidden = true; }, 700);
    mostrarModo("libre");
    dibujarContratos();
}

function pintarBotonSonido() {
    $("btnSonido").textContent = sonido.activo ? "🔊" : "🔇";
    $("btnSonido").setAttribute("aria-pressed", String(sonido.activo));
}

function iniciar() {
    pintarBotonSonido();
    pintarHud();
    if (window.matchMedia("(pointer: coarse)").matches) document.body.classList.add("tactil");
    const desbloquear = () => { sonido.desbloquear(); removeEventListener("pointerdown", desbloquear); removeEventListener("keydown", desbloquear); };
    addEventListener("pointerdown", desbloquear);
    addEventListener("keydown", desbloquear);

    $("btnSonido").addEventListener("click", (e) => { sonido.alternar(); pintarBotonSonido(); e.currentTarget.blur(); });
    $("btnMapa").addEventListener("click", (e) => { mundo?.alternarMapa(); e.currentTarget.blur(); });
    $("btnRenovar").addEventListener("click", (e) => { sonido.clic(); renovarContratos(); dibujarContratos(); e.currentTarget.blur(); });
    $("accion").addEventListener("click", () => mundo?.alInteractuar());
    $("btnAbandonar").addEventListener("click", () => { sonido.clic(); salirDeMision(); });
    $("btnAyuda").addEventListener("click", (e) => { if (mision?.controlador && !mision.terminada) { sonido.clic(); abrirTutorial(); } e.currentTarget.blur(); });
    $("btnEmpezar").addEventListener("click", () => { sonido.clic(); cerrarTutorial(); });
    $("btnDeshacer").addEventListener("click", (e) => { mundo?.alDeshacer(); e.currentTarget.blur(); });
    $("btnReintentar").addEventListener("click", () => aceptarContrato(mision.contrato));
    $("btnContinuar").addEventListener("click", () => { sonido.clic(); salirDeMision(); });
    $("btnSolucion").addEventListener("click", () => {
        verSolucion();
        if (mision.contrato.tipo === "carga") $("bodegaModal").hidden = false;
    });
    $("btnOcultarSolucion").addEventListener("click", () => { mision.viendoSolucion = false; mundo.alternarMapa(false); mostrarResultado(); });
    $("btnSubidaOk").addEventListener("click", () => { sonido.clic(); $("subida").hidden = true; });
    $("btnCerrarBase").addEventListener("click", () => { sonido.clic(); $("base").hidden = true; dibujarContratos(); });
    for (const b of document.querySelectorAll(".pestanas__boton")) b.addEventListener("click", () => { sonido.clic(); abrirPestanaBase(b.dataset.pestana); });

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
        renovarContratos();
        dibujarBitacora();
        avisar("Progreso borrado. ¡A empezar de nuevo!", "ok");
    });

    cargarDatos();
}

// Para depurar desde la consola del navegador.
window.odisea = { get mundo() { return mundo; }, get mision() { return mision; }, get jugador() { return jugador; }, generarContrato, aceptarContrato, salirDeMision, contratos: () => contratos };

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
