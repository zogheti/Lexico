import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
    getDatabase,
    ref,
    set,
    push,
    update,
    get,
    child,
    onValue,
    query,
    orderByChild,
    limitToLast,
    serverTimestamp,
    onDisconnect
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const firebaseConfig = {
    apiKey: "AIzaSyD9bxKUB6P6pCocb8JUS36V5kEIW9Zo3wo",
    authDomain: "lexico-79b03.firebaseapp.com",
    databaseURL: "https://lexico-79b03-default-rtdb.firebaseio.com",
    projectId: "lexico-79b03",
    storageBucket: "lexico-79b03.firebasestorage.app",
    messagingSenderId: "600833182058",
    appId: "1:600833182058:web:919de1056c1d560f3abd13"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const dbRef = ref(db);

// ==========================================
// TOP PAROLE ONLINE
// ==========================================
window.sincronizzaParolaTopFirebase = async function (voceParola) {
    if (!voceParola || !voceParola.id) return;
    try {
        await set(ref(db, `leaderboard/paroleTop/${voceParola.id}`), voceParola);
    } catch (err) {
        console.warn("⚠️ Errore salvataggio parola top su Firebase:", err);
    }
};

window.caricaClassificaFirebase = async function () {
    try {
        const paroleSnap = await get(child(dbRef, "leaderboard/paroleTop"));
        const paroleRemote = paroleSnap.exists()
            ? Object.values(paroleSnap.val())
            : [];

        const modal = document.getElementById("leaderboard-modal");
        if (modal && modal.style.display !== "none" && typeof renderizzaClassificaConDati === "function") {
            renderizzaClassificaConDati(paroleRemote);
        }
    } catch (err) {
        console.warn("⚠️ Impossibile leggere le top parole da Firebase:", err);
    }
};

// ==========================================
// COSTANTI E STATO MULTIPLAYER
// ==========================================
const CATEGORIE_CLASSIFICA_ONLINE = {
    single_facile: {
        path: "leaderboard/singleplayer/facile",
        titolo: "Classifica Facile - Top 10"
    },
    single_medio: {
        path: "leaderboard/singleplayer/medio",
        titolo: "Classifica Medio - Top 10"
    },
    single_difficile: {
        path: "leaderboard/singleplayer/difficile",
        titolo: "Classifica Difficile - Top 10"
    },
    single_estremo: {
        path: "leaderboard/singleplayer/estremo",
        titolo: "Classifica Estrema - Top 10"
    },
    multi_6: {
        path: "leaderboard/multiplayer/6",
        titolo: "Multiplayer 6 Turni - Top 10"
    },
    multi_10: {
        path: "leaderboard/multiplayer/10",
        titolo: "Multiplayer 10 Turni - Top 10"
    }
};

const MAX_GIOCATORI_STANZA = 10;
const TURNI_ONLINE_OPZIONI = [6, 10];
const DURATA_TURNO_ONLINE_SEC = 90;
const RITARDO_ELIMINAZIONE_STANZA_MS = 8000;
const FINESTRA_BONUS_PRIMI_N = 20;
const STORAGE_NOME_KEY = "scarabeo_nome_giocatore_online";

const playerId =
    sessionStorage.getItem("scarabeo_online_player_id") ||
    `p_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
sessionStorage.setItem("scarabeo_online_player_id", playerId);

let categoriaClassificaAperta = null;
let recordClassificaApertoId = null;
let unsubscribeLeaderboardCategoria = null;
let partitaOnlineRegistrataInClassifica = false;
let currentRoomId = null;
let unsubscribeRoom = null;
let unsubscribeRoomsList = null;
let roomData = null;
let turniSelezionatiLobby = 10;
let sacchettoOnline = [];
let scartiOnline = [];
let turnoOnlineCorrente = 1;
let maxTurniOnline = 10;
let partitaOnlineInizializzata = false;
let timerTurnoInterval = null;
let turnoCompletatoInviato = false;
let stanzaEliminata = false;
let esitoTurnoInAttesaTripletta = null;
let popupFinaleMultiplayerMostrato = false;
let azionePuliziaStanzaInUscita = null;

function isParolaValidaDizionario(parola) {
    const pulita = String(parola || "").trim().toLowerCase();
    return Boolean(pulita) && typeof parole !== "undefined" && Array.isArray(parole) && parole.includes(pulita);
}

function aggiornaStatoPulsantiTurniLobby(numTurni) {
    turniSelezionatiLobby = TURNI_ONLINE_OPZIONI.includes(numTurni) ? numTurni : 10;

    document.querySelectorAll(".turn-select-btn").forEach(btn => {
        const valoreBtn = parseInt(btn.dataset.turns || "10", 10);
        btn.classList.toggle("selected-turns", valoreBtn === turniSelezionatiLobby);
    });
}

// ==========================================
// GESTIONE NOME E MODALI STANZA / LOBBY
// ==========================================
function getNomeGiocatore() {
    const input = document.getElementById("online-player-name");
    const nome = (input?.value || localStorage.getItem(STORAGE_NOME_KEY) || "").trim();
    if (nome) {
        localStorage.setItem(STORAGE_NOME_KEY, nome);
    }
    return nome;
}

function caricaNomeSalvato() {
    const input = document.getElementById("online-player-name");
    const salvato = localStorage.getItem(STORAGE_NOME_KEY) || "";
    if (input && salvato) {
        input.value = salvato;
    }
}

function apriLobbyOnline() {
    caricaNomeSalvato();
    aggiornaStatoPulsantiTurniLobby(turniSelezionatiLobby);
    const lobbyModal = document.getElementById("online-lobby-modal");
    if (lobbyModal) {
        lobbyModal.style.display = "flex";
    }
    ascoltaStanzeAttive();
}

function chiudiLobbyOnline() {
    const lobbyModal = document.getElementById("online-lobby-modal");
    if (lobbyModal) {
        lobbyModal.style.display = "none";
    }
    if (unsubscribeRoomsList) {
        unsubscribeRoomsList();
        unsubscribeRoomsList = null;
    }
}

function mostraStanzaAttesa() {
    chiudiLobbyOnline();
    const waitingModal = document.getElementById("room-waiting-modal");
    if (waitingModal) {
        waitingModal.style.display = "flex";
    }
}

function chiudiStanzaAttesa() {
    const waitingModal = document.getElementById("room-waiting-modal");
    if (waitingModal) {
        waitingModal.style.display = "none";
    }
}

async function creaStanza() {
    const nome = getNomeGiocatore();
    if (!nome) {
        alert("⚠️ Inserisci obbligatoriamente il nome del giocatore prima di creare una stanza.");
        document.getElementById("online-player-name")?.focus();
        return;
    }

    const maxTurns = TURNI_ONLINE_OPZIONI.includes(turniSelezionatiLobby) ? turniSelezionatiLobby : 10;
    const roomsRef = ref(db, "rooms");
    const newRoomRef = push(roomsRef);
    const roomId = newRoomRef.key;

    await set(newRoomRef, {
        meta: {
            hostId: playerId,
            status: "lobby",
            currentTurn: 1,
            maxTurns,
            maxPlayers: MAX_GIOCATORI_STANZA,
            turnDuration: DURATA_TURNO_ONLINE_SEC,
            turnStartAt: null,
            createdAt: serverTimestamp()
        },
        players: {
            [playerId]: {
                name: nome,
                isHost: true,
                totalScore: 0,
                lastTurnScore: 0,
                lastTurnWord: "-",
                turnFinished: false,
                nextTurnReady: false,
                joinedAt: Date.now()
            }
        }
    });

    onDisconnect(ref(db, `rooms/${roomId}/players/${playerId}`)).remove();
    ascoltaStanza(roomId);
}

async function entraInStanza(roomId) {
    const nome = getNomeGiocatore();
    if (!nome) {
        alert("⚠️ Inserisci obbligatoriamente il nome del giocatore prima di entrare in una stanza.");
        document.getElementById("online-player-name")?.focus();
        return;
    }

    const roomRef = ref(db, `rooms/${roomId}`);
    const snap = await get(roomRef);
    if (!snap.exists()) {
        alert("Stanza non più disponibile.");
        return;
    }

    const data = snap.val();
    if (data.meta?.status !== "lobby") {
        alert("La partita in questa stanza è già iniziata o terminata.");
        return;
    }

    const players = data.players || {};
    const numPlayers = Object.keys(players).length;

    if (!players[playerId] && numPlayers >= MAX_GIOCATORI_STANZA) {
        alert(`La stanza ha già raggiunto il limite di ${MAX_GIOCATORI_STANZA} giocatori.`);
        return;
    }

    await set(ref(db, `rooms/${roomId}/players/${playerId}`), {
        name: nome,
        isHost: data.meta?.hostId === playerId,
        totalScore: 0,
        lastTurnScore: 0,
        lastTurnWord: "-",
        turnFinished: false,
        nextTurnReady: false,
        joinedAt: players[playerId]?.joinedAt ?? Date.now()
    });

    onDisconnect(ref(db, `rooms/${roomId}/players/${playerId}`)).remove();
    ascoltaStanza(roomId);
}

async function avviaPartitaOnline() {
    if (!currentRoomId || roomData?.meta?.hostId !== playerId) return;

    partitaOnlineRegistrataInClassifica = false;
    popupFinaleMultiplayerMostrato = false;
    azionePuliziaStanzaInUscita = null;

    const maxTurns = TURNI_ONLINE_OPZIONI.includes(roomData?.meta?.maxTurns)
        ? roomData.meta.maxTurns
        : 10;
    const deckIniziale = creaSacchettoCondiviso();

    const updates = {
        deck: deckIniziale,
        "meta/status": "playing",
        "meta/maxTurns": maxTurns,
        "meta/currentTurn": 1,
        "meta/turnDuration": DURATA_TURNO_ONLINE_SEC,
        "meta/turnStartAt": Date.now()
    };

    Object.keys(roomData?.players || {}).forEach(pid => {
        updates[`players/${pid}/totalScore`] = 0;
        updates[`players/${pid}/lastTurnScore`] = 0;
        updates[`players/${pid}/lastTurnWord`] = "-";
        updates[`players/${pid}/turnFinished`] = false;
        updates[`players/${pid}/nextTurnReady`] = false;
    });

    await update(ref(db, `rooms/${currentRoomId}`), updates);
}

async function esciDallaStanza() {
    if (!currentRoomId) {
        chiudiStanzaAttesa();
        return;
    }

    const roomId = currentRoomId;
    const eraHost = roomData?.meta?.hostId === playerId;
    const altriGiocatori = Object.entries(roomData?.players || {})
        .filter(([pid]) => pid !== playerId)
        .sort(([, a], [, b]) => (a.joinedAt || 0) - (b.joinedAt || 0));

    await set(ref(db, `rooms/${roomId}/players/${playerId}`), null);

    if (altriGiocatori.length === 0) {
        await set(ref(db, `rooms/${roomId}`), null);
    } else if (eraHost) {
        const [nuovoHostId] = altriGiocatori[0];
        await update(ref(db, `rooms/${roomId}`), {
            "meta/hostId": nuovoHostId,
            [`players/${nuovoHostId}/isHost`]: true
        });
    }

    if (unsubscribeRoom) {
        unsubscribeRoom();
        unsubscribeRoom = null;
    }
    currentRoomId = null;
    roomData = null;

    chiudiStanzaAttesa();
    apriLobbyOnline();
}

function ascoltaStanzeAttive() {
    if (unsubscribeRoomsList) {
        unsubscribeRoomsList();
        unsubscribeRoomsList = null;
    }

    const roomsRef = ref(db, "rooms");
    unsubscribeRoomsList = onValue(roomsRef, snapshot => {
        const container = document.getElementById("rooms-list");
        if (!container) return;

        const val = snapshot.val() || {};
        const entries = Object.entries(val).filter(
            ([, r]) => r?.meta?.status === "lobby" && Object.keys(r.players || {}).length > 0
        );

        if (entries.length === 0) {
            container.innerHTML = `<p class="info">Nessuna stanza attiva al momento. Creane una!</p>`;
            return;
        }

        container.innerHTML = entries
            .map(([id, r]) => {
                const count = Object.keys(r.players || {}).length;
                const hostName = Object.values(r.players || {}).find(p => p.isHost)?.name || "Host";
                const turniStanza = TURNI_ONLINE_OPZIONI.includes(r?.meta?.maxTurns) ? r.meta.maxTurns : 10;
                const piena = count >= MAX_GIOCATORI_STANZA;
                return `
                    <div class="online-room-row">
                        <div>
                            <strong>Stanza di ${hostName}</strong>
                            <span class="online-room-meta">🎯 ${turniStanza} turni • 👥 ${count}/${MAX_GIOCATORI_STANZA} giocatori</span>
                        </div>
                        <button type="button" class="game-button" data-room-id="${id}" ${piena ? "disabled" : ""}>
                            ${piena ? "Piena" : "Entra"}
                        </button>
                    </div>
                `;
            })
            .join("");

        container.querySelectorAll("button[data-room-id]").forEach(btn => {
            btn.addEventListener("click", () => entraInStanza(btn.dataset.roomId));
        });
    });
}

function ascoltaStanza(roomId) {
    if (!roomId) return;

    if (unsubscribeRoom) {
        unsubscribeRoom();
        unsubscribeRoom = null;
    }

    currentRoomId = roomId;
    const roomRef = ref(db, `rooms/${roomId}`);

    unsubscribeRoom = onValue(roomRef, snapshot => {
        if (!snapshot.exists()) {
            if (currentRoomId === roomId) {
                currentRoomId = null;
                roomData = null;
                chiudiStanzaAttesa();
            }
            return;
        }

        roomData = snapshot.val();
        sincronizzaInterfacciaStanza();
    });
}

function aggiornaListaGiocatoriAttesa(playersEntries, isHost) {
    mostraStanzaAttesa();

    const listEl = document.getElementById("waiting-players-list");
    const subtitleEl = document.getElementById("waiting-room-subtitle");
    const startBtn = document.getElementById("start-online-game");
    const turniStanza = TURNI_ONLINE_OPZIONI.includes(roomData?.meta?.maxTurns) ? roomData.meta.maxTurns : 10;

    if (subtitleEl) {
        subtitleEl.textContent = isHost
            ? `Partita da ${turniStanza} turni • Giocatori (${playersEntries.length}/${MAX_GIOCATORI_STANZA}) — Sei l'host, puoi avviare.`
            : `Partita da ${turniStanza} turni • Giocatori (${playersEntries.length}/${MAX_GIOCATORI_STANZA}) — In attesa dell'host...`;
    }

    if (listEl) {
        listEl.innerHTML = playersEntries
            .map(([, p]) => {
                const badge = p.isHost ? `<span class="online-badge-host">HOST</span>` : "";
                return `
                    <li>
                        <span>${p.name || "Giocatore"}</span>
                        ${badge}
                    </li>
                `;
            })
            .join("");
    }

    if (startBtn) {
        startBtn.style.display = isHost ? "inline-block" : "none";
        startBtn.disabled = !isHost || playersEntries.length === 0;
    }
}

// ==========================================
// SACCHETTO CONDIVISO, TESSERE E HUD ONLINE
// ==========================================
function creaSacchettoCondiviso() {
    const base = typeof generaSacchetto === "function" ? [...generaSacchetto()] : [];
    if (typeof shuffleArray === "function") {
        shuffleArray(base);
    }
    return base;
}

function inserisciBonusTraPrime50Locali(tessereBonus) {
    if (!Array.isArray(tessereBonus) || tessereBonus.length === 0) return;

    tessereBonus.forEach(bonusTile => {
        const limiteMax = Math.min(FINESTRA_BONUS_PRIMI_N, sacchettoOnline.length);
        const idxInserimento = Math.floor(Math.random() * (limiteMax + 1));
        sacchettoOnline.splice(idxInserimento, 0, bonusTile);
    });
}

function pescaPrime16Online() {
    tessereDisponibili = [];
    for (let i = 0; i < 16; i++) {
        if (sacchettoOnline.length === 0) {
            if (scartiOnline.length > 0) {
                sacchettoOnline.push(...scartiOnline);
                scartiOnline = [];
            } else {
                sacchettoOnline.push(...creaSacchettoCondiviso());
            }
        }
        tessereDisponibili.push(sacchettoOnline.shift());
    }
}

function pescaRimastiOnline() {
    parolaCostruita.forEach(item => {
        if (!item) return;
        if (sacchettoOnline.length === 0) {
            if (scartiOnline.length > 0) {
                sacchettoOnline.push(...scartiOnline);
                scartiOnline = [];
            } else {
                sacchettoOnline.push(...creaSacchettoCondiviso());
            }
        }
        tessereDisponibili[item.indiceTessera] = sacchettoOnline.shift();
    });
}

function controllaERimescolaOnlineSeNecessario() {
    if (typeof contaDistribuzione !== "function") return;

    const { vocali, consonanti } = contaDistribuzione(tessereDisponibili);
    if (vocali < 3 || consonanti < 3) {
        sacchettoOnline.push(...tessereDisponibili);
        if (typeof shuffleArray === "function") {
            shuffleArray(sacchettoOnline);
        }
        pescaPrime16Online();
        if (typeof mostraModaleRimescoloAutomatico === "function") {
            mostraModaleRimescoloAutomatico(vocali, consonanti);
        }
    }
}

function assicuraElementoPunteggioBarraOnline() {
    const bar = document.getElementById("online-round-bar");
    if (!bar) return null;

    let scoreEl = document.getElementById("online-round-score");
    if (!scoreEl) {
        scoreEl = document.createElement("span");
        scoreEl.id = "online-round-score";
        bar.appendChild(scoreEl);
    }
    return scoreEl;
}

function aggiornaHudTurnoOnline(secondiRimasti = DURATA_TURNO_ONLINE_SEC, durataTotale = DURATA_TURNO_ONLINE_SEC) {
    const infoBar = document.getElementById("info-bar");
    const progressContainer = document.getElementById("progress-container");
    const progressBar = document.getElementById("progress-bar");
    const roundBar = document.getElementById("online-round-bar");
    const roundInd = document.getElementById("online-round-indicator");
    const timerEl = document.getElementById("online-timer");
    const scoreEl = assicuraElementoPunteggioBarraOnline();

    if (infoBar) infoBar.style.display = "none";
    if (progressContainer) progressContainer.style.display = "block";
    if (roundBar) roundBar.style.display = "flex";

    if (roundInd) roundInd.textContent = `Turno ${turnoOnlineCorrente} / ${maxTurniOnline}`;
    if (timerEl) timerEl.textContent = `⏱️ ${secondiRimasti}s`;
    if (scoreEl) scoreEl.textContent = `🏆 ${punteggioTotale}`;

    if (progressBar) {
        const totale = durataTotale > 0 ? durataTotale : DURATA_TURNO_ONLINE_SEC;
        const percentuale = Math.max(0, Math.min(100, (secondiRimasti / totale) * 100));
        progressBar.style.width = `${percentuale}%`;

        progressBar.classList.remove("timer-half", "timer-critical");
        if (secondiRimasti <= 15) {
            progressBar.classList.add("timer-critical");
        } else if (secondiRimasti <= totale / 2) {
            progressBar.classList.add("timer-half");
        }
    }
}

function fermaTimerTurnoOnline() {
    if (timerTurnoInterval) {
        clearInterval(timerTurnoInterval);
        timerTurnoInterval = null;
    }
}

function avviaTimerTurnoOnline(turnStartAt, durationSec = DURATA_TURNO_ONLINE_SEC) {
    fermaTimerTurnoOnline();

    if (roomData?.meta?.currentTurn) {
        turnoOnlineCorrente = roomData.meta.currentTurn;
    }
    if (roomData?.meta?.maxTurns && TURNI_ONLINE_OPZIONI.includes(roomData.meta.maxTurns)) {
        maxTurniOnline = roomData.meta.maxTurns;
    }

    const tick = () => {
        if (!window.isPartitaOnlineAttiva || turnoCompletatoInviato) return;
        const startMs = typeof turnStartAt === "number" ? turnStartAt : Date.now();
        const elapsed = Math.floor((Date.now() - startMs) / 1000);
        const rimasti = Math.max(0, durationSec - elapsed);

        aggiornaHudTurnoOnline(rimasti, durationSec);

        if (rimasti <= 0) {
            fermaTimerTurnoOnline();
            gestisciScadenzaTempoTurnoOnline();
        }
    };

    tick();
    timerTurnoInterval = setInterval(tick, 400);
}

// ==========================================
// FLUSSO PARTITA ONLINE, MODALE INTERMEDIA E FINE PARTITA
// ==========================================
function inizializzaPartitaLocaleDaStanza(data) {
    if (partitaOnlineInizializzata) return;
    partitaOnlineInizializzata = true;
    window.isPartitaOnlineAttiva = true;
    turnoCompletatoInviato = false;
    stanzaEliminata = false;
    popupFinaleMultiplayerMostrato = false;
    azionePuliziaStanzaInUscita = null;

    maxTurniOnline = TURNI_ONLINE_OPZIONI.includes(data.meta?.maxTurns) ? data.meta.maxTurns : 10;
    turnoOnlineCorrente = data.meta?.currentTurn || 1;
    punteggioTotale = 0;
    punteggioRound = 0;
    parolePerRound = [];
    parolaPunteggioMassimo = { parola: "", punteggio: 0 };
    parolaCostruita = new Array(MAX_SLOT).fill(null);
    scartiOnline = [];
    sacchettoOnline = Array.isArray(data.deck) ? [...data.deck] : creaSacchettoCondiviso();

    chiudiStanzaAttesa();
    if (typeof mostraAreaDiGioco === "function") {
        mostraAreaDiGioco();
    }

    pescaPrime16Online();
    controllaERimescolaOnlineSeNecessario();
    if (typeof mostraSlot === "function") mostraSlot();
    if (typeof mostraTessere === "function") mostraTessere();
    aggiornaHudTurnoOnline(data.meta?.turnDuration || DURATA_TURNO_ONLINE_SEC);
    if (typeof aggiornaPunteggioLive === "function") aggiornaPunteggioLive();
    avviaTimerTurnoOnline(
        data.meta?.turnStartAt || Date.now(),
        data.meta?.turnDuration || DURATA_TURNO_ONLINE_SEC
    );

    esitoTurnoInAttesaTripletta = null;

    window.onTriplettaOnlineScelta = async (tessereBonus) => {
        inserisciBonusTraPrime50Locali(tessereBonus);
        pescaRimastiOnline();
        parolaCostruita = new Array(MAX_SLOT).fill(null);
        if (typeof mostraTessere === "function") mostraTessere();
        if (typeof mostraSlot === "function") mostraSlot();
        if (typeof aggiornaPunteggioLive === "function") aggiornaPunteggioLive();

        const esito = esitoTurnoInAttesaTripletta || { punti: punteggioRound || 0, parola: "-" };
        esitoTurnoInAttesaTripletta = null;
        await completaTurnoGiocatoreOnline(esito.punti, esito.parola);
    };

    agganciaIntercettazioneInvioParolaOnline();
    collegaPulsanteProssimoTurnoOnline();
}

function agganciaIntercettazioneInvioParolaOnline() {
    const checkBtn = document.getElementById("check-word");
    if (!checkBtn || checkBtn.dataset.onlineHooked === "true") return;
    checkBtn.dataset.onlineHooked = "true";

    checkBtn.addEventListener("click", (e) => {
        if (!window.isPartitaOnlineAttiva || turnoCompletatoInviato) return;
        e.stopImmediatePropagation();
        gestisciInvioParolaOnline();
    }, true);
}

function trovaMiglioreParolaSalvataDisponibile() {
    if (!Array.isArray(paroleSalvate) || paroleSalvate.length === 0) return null;

    const disponibili = paroleSalvate.filter(voce => {
        const parolaVoce = String(voce?.parola || "").trim();
        if (!isParolaValidaDizionario(parolaVoce)) return false;

        return typeof verificaDisponibilitaParolaSalvata === "function"
            ? verificaDisponibilitaParolaSalvata(voce)
            : Array.isArray(voce.slots) && voce.slots.length > 0;
    });

    if (disponibili.length === 0) return null;

    return [...disponibili].sort((a, b) => (b.punteggio || 0) - (a.punteggio || 0))[0];
}

async function finalizzaOChiediTriplettaOnline(puntiTurno, parolaTurno) {
    if (roomData?.meta?.currentTurn) {
        turnoOnlineCorrente = roomData.meta.currentTurn;
    }
    if (roomData?.meta?.maxTurns && TURNI_ONLINE_OPZIONI.includes(roomData.meta.maxTurns)) {
        maxTurniOnline = roomData.meta.maxTurns;
    }

    esitoTurnoInAttesaTripletta = { punti: puntiTurno, parola: parolaTurno };

    if (turnoOnlineCorrente >= maxTurniOnline) {
        parolaCostruita = new Array(MAX_SLOT).fill(null);
        if (typeof mostraSlot === "function") mostraSlot();
        if (typeof mostraTessere === "function") mostraTessere();
        if (typeof aggiornaPunteggioLive === "function") aggiornaPunteggioLive();

        const esito = esitoTurnoInAttesaTripletta;
        esitoTurnoInAttesaTripletta = null;
        await completaTurnoGiocatoreOnline(esito.punti, esito.parola);
        return;
    }

    if (typeof apriBonusModalOnline === "function") {
        apriBonusModalOnline(parolaTurno !== "-" ? parolaTurno : "Nessuna parola", puntiTurno);
    }
}

async function gestisciInvioParolaOnline() {
    const parola = typeof getParolaDaSlot === "function" ? getParolaDaSlot() : "";
    const risultato = document.getElementById("result");

    if (typeof playSuonoConfermaParola === "function") {
        playSuonoConfermaParola();
    }

    if (!parola.trim()) {
        if (risultato) {
            risultato.textContent = "❗ Nessuna parola composta.";
            risultato.className = "error";
        }
        return;
    }

    if (!isParolaValidaDizionario(parola)) {
        if (risultato) {
            risultato.innerHTML = `❌ <strong>${parola}</strong> non è una parola valida.`;
            risultato.className = "error";
        }
        return;
    }

    const parolaMaiuscola = parola.toUpperCase();
    const puntiOttenuti = typeof calcolaPunteggio === "function" ? calcolaPunteggio() : 0;
    punteggioRound = puntiOttenuti;
    punteggioTotale += puntiOttenuti;
    fermaTimerTurnoOnline();

    if (puntiOttenuti > parolaPunteggioMassimo.punteggio) {
        parolaPunteggioMassimo = { parola: parolaMaiuscola, punteggio: puntiOttenuti };
    }
    if (!parolePerRound[turnoOnlineCorrente - 1]) {
        parolePerRound[turnoOnlineCorrente - 1] = [];
    }
    parolePerRound[turnoOnlineCorrente - 1].push({ parola: parolaMaiuscola, punteggio: puntiOttenuti });

    if (typeof salvaParolaAlta === "function") {
        salvaParolaAlta(parolaMaiuscola, puntiOttenuti);
    }

    parolaCostruita.forEach(item => {
        if (item) scartiOnline.push(tessereDisponibili[item.indiceTessera]);
    });

    if (typeof svuotaParoleSalvate === "function") {
        svuotaParoleSalvate();
    }

    aggiornaHudTurnoOnline();

    if (risultato) {
        risultato.innerHTML = `✅ Parola valida: <strong>${parolaMaiuscola}</strong> - Punti ottenuti: <strong>${puntiOttenuti}</strong>`;
        risultato.className = "success";
    }

    await finalizzaOChiediTriplettaOnline(puntiOttenuti, parolaMaiuscola);
}

function apriBonusModalOnline(parola, punti) {
    const modal = document.getElementById("bonus-modal");
    if (!modal) return;

    const titleEl = modal.querySelector("h2");
    const messaggioEl = document.getElementById("bonus-message");

    if (titleEl) {
        titleEl.textContent = `✨ Turno ${turnoOnlineCorrente}/${maxTurniOnline} completato`;
    }

    if (messaggioEl) {
        messaggioEl.innerHTML = `Parola inviata: <strong>${parola}</strong><br>Punteggio ottenuto: <strong>${punti}</strong>`;
    }

    modal.style.display = "flex";

    if (typeof riempiGrigliaBonus === "function") {
        riempiGrigliaBonus();
    }
    if (typeof mostraRiepilogoSacchetto === "function") {
        mostraRiepilogoSacchetto();
    }
}

async function gestisciScadenzaTempoTurnoOnline() {
    if (turnoCompletatoInviato || esitoTurnoInAttesaTripletta || !currentRoomId) return;

    fermaTimerTurnoOnline();
    const miglioreSalvata = trovaMiglioreParolaSalvataDisponibile();

    let puntiTurno = 0;
    let parolaTurno = "-";

    if (miglioreSalvata) {
        parolaCostruita = new Array(MAX_SLOT).fill(null);
        miglioreSalvata.slots.forEach(({ lettera, indiceTessera, slotIndex }) => {
            if (slotIndex < MAX_SLOT) {
                parolaCostruita[slotIndex] = { lettera, indiceTessera };
            }
        });

        parolaTurno = (miglioreSalvata.parola || getParolaDaSlot() || "").toUpperCase();
        puntiTurno = typeof calcolaPunteggio === "function"
            ? calcolaPunteggio()
            : (miglioreSalvata.punteggio || 0);

        punteggioRound = puntiTurno;
        punteggioTotale += puntiTurno;

        if (puntiTurno > parolaPunteggioMassimo.punteggio) {
            parolaPunteggioMassimo = { parola: parolaTurno, punteggio: puntiTurno };
        }
        if (!parolePerRound[turnoOnlineCorrente - 1]) {
            parolePerRound[turnoOnlineCorrente - 1] = [];
        }
        parolePerRound[turnoOnlineCorrente - 1].push({ parola: parolaTurno, punteggio: puntiTurno });

        if (typeof salvaParolaAlta === "function") {
            salvaParolaAlta(parolaTurno, puntiTurno);
        }

        parolaCostruita.forEach(item => {
            if (item) scartiOnline.push(tessereDisponibili[item.indiceTessera]);
        });

        if (typeof svuotaParoleSalvate === "function") {
            svuotaParoleSalvate();
        }

        aggiornaHudTurnoOnline();

        const risultato = document.getElementById("result");
        if (risultato) {
            risultato.innerHTML = `⏰ Tempo scaduto! Inviata parola salvata: <strong>${parolaTurno}</strong> (+${puntiTurno} pt)`;
            risultato.className = "success";
        }
    } else {
        parolaCostruita = new Array(MAX_SLOT).fill(null);
        if (typeof svuotaParoleSalvate === "function") {
            svuotaParoleSalvate();
        }
        if (typeof mostraSlot === "function") mostraSlot();
        if (typeof mostraTessere === "function") mostraTessere();
        if (typeof aggiornaPunteggioLive === "function") aggiornaPunteggioLive();

        const risultato = document.getElementById("result");
        if (risultato) {
            risultato.textContent = "⏰ Tempo scaduto! Scegli una tripletta per continuare.";
            risultato.className = "info";
        }
    }

    await finalizzaOChiediTriplettaOnline(puntiTurno, parolaTurno);
}

function estraiTop10ParoleLocali() {
    const raccolte = [];
    if (Array.isArray(parolePerRound)) {
        parolePerRound.forEach(listaRound => {
            if (!Array.isArray(listaRound)) return;
            listaRound.forEach(voce => {
                if (!voce || !voce.parola) return;
                const word = String(voce.parola).toUpperCase();
                const score = Number(voce.punti ?? voce.punteggio ?? 0);
                if (word && word !== "-" && isParolaValidaDizionario(word)) {
                    raccolte.push({ word, score });
                }
            });
        });
    }

    raccolte.sort((a, b) => (b.score || 0) - (a.score || 0));
    return raccolte.slice(0, 10);
}

async function completaTurnoGiocatoreOnline(puntiTurno, parolaGiocata = "-") {
    if (turnoCompletatoInviato || !currentRoomId) return;
    turnoCompletatoInviato = true;
    fermaTimerTurnoOnline();

    const parolaValidaInviata = parolaGiocata && parolaGiocata !== "-" && isParolaValidaDizionario(parolaGiocata)
        ? String(parolaGiocata).toUpperCase()
        : "-";
    const puntiValidiInviati = parolaValidaInviata !== "-" ? (Number(puntiTurno) || 0) : 0;

    const topWordsLocali = estraiTop10ParoleLocali();

    await update(ref(db, `rooms/${currentRoomId}/players/${playerId}`), {
        lastTurnScore: puntiValidiInviati,
        lastTurnWord: parolaValidaInviata,
        totalScore: punteggioTotale,
        topWords: topWordsLocali,
        turnFinished: true
    });

    mostraModaleIntermediaTurnoOnline();
}

function mostraModaleIntermediaTurnoOnline() {
    if (!turnoCompletatoInviato) return;

    const modal = document.getElementById("round-intermission-modal");
    const titleEl = document.getElementById("intermission-title");
    const statusEl = document.getElementById("intermission-status");
    const listEl = document.getElementById("intermission-players-list");
    const nextBtn = document.getElementById("next-online-round");

    if (!modal || !roomData) return;
    modal.style.display = "flex";

    const playersEntries = Object.entries(roomData.players || {});
    const tuttiFiniti = playersEntries.length > 0 && playersEntries.every(([, p]) => p.turnFinished === true);
    const votiPronti = playersEntries.filter(([, p]) => p.nextTurnReady === true).length;
    const totaleGiocatori = playersEntries.length;
    const ioHoVotato = Boolean(roomData.players?.[playerId]?.nextTurnReady);

    if (titleEl) {
        titleEl.textContent = `Riepilogo Turno ${turnoOnlineCorrente} / ${maxTurniOnline}`;
    }

    if (statusEl) {
        if (!tuttiFiniti) {
            statusEl.textContent = "In attesa che tutti i giocatori completino il turno...";
        } else {
            statusEl.textContent = `Tutti hanno finito il turno! Pronti per il prossimo: ${votiPronti}/${totaleGiocatori}`;
        }
    }

    if (listEl) {
        const ordinati = [...playersEntries].sort(([, a], [, b]) => (b.lastTurnScore || 0) - (a.lastTurnScore || 0));
        listEl.innerHTML = ordinati
            .map(([, p]) => {
                const statoTurno = p.turnFinished
                    ? (p.nextTurnReady ? "⏭️ Pronto" : "✅ Completato")
                    : "⏳ In gioco";
                const puntiTurno = p.lastTurnScore || 0;
                const parolaTurno = p.lastTurnWord && p.lastTurnWord !== "-" ? p.lastTurnWord : "Nessuna parola";
                return `
                    <div class="online-score-row">
                        <div>
                            <strong>${p.name || "Giocatore"}</strong>
                            <div><strong>${parolaTurno}</strong> • Punti: <strong>+${puntiTurno}</strong></div>
                        </div>
                        <span>${statoTurno}</span>
                    </div>
                `;
            })
            .join("");
    }

    if (nextBtn) {
        nextBtn.style.display = "inline-block";
        nextBtn.disabled = !tuttiFiniti || ioHoVotato;
        const labelBase = turnoOnlineCorrente >= maxTurniOnline ? "🏁 Termina partita" : "⏭️ Prossimo turno";
        nextBtn.textContent = `${labelBase} (${votiPronti}/${totaleGiocatori})`;
    }
}

function collegaPulsanteProssimoTurnoOnline() {
    const nextBtn = document.getElementById("next-online-round");
    if (!nextBtn || nextBtn.dataset.bound === "true") return;
    nextBtn.dataset.bound = "true";

    nextBtn.addEventListener("click", async () => {
        if (!currentRoomId || !roomData) return;

        const playersEntries = Object.entries(roomData.players || {});
        const tuttiFiniti = playersEntries.length > 0 && playersEntries.every(([, p]) => p.turnFinished === true);
        if (!tuttiFiniti) return;

        await update(ref(db, `rooms/${currentRoomId}/players/${playerId}`), {
            nextTurnReady: true
        });

        const snap = await get(ref(db, `rooms/${currentRoomId}`));
        if (!snap.exists()) return;
        const aggiornata = snap.val();
        const tuttiGiocatori = Object.values(aggiornata.players || {});
        const tuttiPronti = tuttiGiocatori.length > 0 && tuttiGiocatori.every(p => p.nextTurnReady === true);

        if (!tuttiPronti) return;

        const updates = {};
        Object.keys(aggiornata.players || {}).forEach(pid => {
            updates[`players/${pid}/turnFinished`] = false;
            updates[`players/${pid}/nextTurnReady`] = false;
            updates[`players/${pid}/lastTurnScore`] = 0;
            updates[`players/${pid}/lastTurnWord`] = "-";
        });

        if (turnoOnlineCorrente >= maxTurniOnline) {
            updates["meta/status"] = "finished";
        } else {
            updates["meta/currentTurn"] = turnoOnlineCorrente + 1;
            updates["meta/turnStartAt"] = Date.now();
            updates["meta/turnDuration"] = DURATA_TURNO_ONLINE_SEC;
        }

        await update(ref(db, `rooms/${currentRoomId}`), updates);
    });
}

function sincronizzaInterfacciaStanza() {
    if (!roomData) return;
    const status = roomData.meta?.status;
    const players = Object.entries(roomData.players || {}).sort(
        ([, a], [, b]) => (a.joinedAt || 0) - (b.joinedAt || 0)
    );
    const isHost = roomData.meta?.hostId === playerId;

    if (status === "lobby") {
        aggiornaListaGiocatoriAttesa(players, isHost);
    } else if (status === "playing") {
        const turnoDaFirebase = roomData.meta?.currentTurn || 1;
        maxTurniOnline = TURNI_ONLINE_OPZIONI.includes(roomData.meta?.maxTurns) ? roomData.meta.maxTurns : 10;

        if (!partitaOnlineInizializzata) {
            turnoOnlineCorrente = turnoDaFirebase;
            inizializzaPartitaLocaleDaStanza(roomData);
            return;
        }

        if (turnoDaFirebase !== turnoOnlineCorrente) {
            turnoOnlineCorrente = turnoDaFirebase;
            turnoCompletatoInviato = false;
            punteggioRound = 0;

            const intermissionModal = document.getElementById("round-intermission-modal");
            if (intermissionModal) intermissionModal.style.display = "none";

            parolaCostruita = new Array(MAX_SLOT).fill(null);
            if (typeof mostraSlot === "function") mostraSlot();
            if (typeof mostraTessere === "function") mostraTessere();
            if (typeof aggiornaPunteggioLive === "function") aggiornaPunteggioLive();
            aggiornaHudTurnoOnline(roomData.meta?.turnDuration || DURATA_TURNO_ONLINE_SEC);
            avviaTimerTurnoOnline(
                roomData.meta?.turnStartAt || Date.now(),
                roomData.meta?.turnDuration || DURATA_TURNO_ONLINE_SEC
            );
        } else if (turnoCompletatoInviato) {
            mostraModaleIntermediaTurnoOnline();
        }
    } else if (status === "finished") {
        gestisciFinePartitaOnline();
    }
}

function puliziaLocalePostPartita() {
    fermaTimerTurnoOnline();
    window.isPartitaOnlineAttiva = false;
    window.onTriplettaOnlineScelta = null;
    partitaOnlineInizializzata = false;

    currentRoomId = null;
    roomData = null;

    if (unsubscribeRoom) {
        unsubscribeRoom();
        unsubscribeRoom = null;
    }
}

function pianificaEliminazioneStanzaHost(roomIdDaEliminare, snapshotStanza) {
    if (!roomIdDaEliminare || stanzaEliminata) return;
    stanzaEliminata = true;

    const hostId = snapshotStanza?.meta?.hostId;
    const playersEntries = Object.entries(snapshotStanza?.players || {}).sort(
        ([, a], [, b]) => (a.joinedAt || 0) - (b.joinedAt || 0)
    );
    const primoGiocatoreId = playersEntries[0]?.[0] || null;
    const sonoResponsabilePulizia =
        hostId === playerId || (!snapshotStanza?.players?.[hostId] && primoGiocatoreId === playerId);

    if (!sonoResponsabilePulizia) return;

    setTimeout(async () => {
        try {
            await set(ref(db, `rooms/${roomIdDaEliminare}`), null);
        } catch (err) {
            console.warn("⚠️ Errore durante l'eliminazione automatica della stanza:", err);
        }
    }, RITARDO_ELIMINAZIONE_STANZA_MS);
}

function assicuraPopupClassificaFinaleMultiplayer() {
    let modal = document.getElementById("multiplayer-results-modal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "multiplayer-results-modal";
    modal.style.cssText = [
        "display:none",
        "position:fixed",
        "inset:0",
        "z-index:2500",
        "background:rgba(15,23,42,0.78)",
        "align-items:center",
        "justify-content:center",
        "padding:16px"
    ].join(";");

    modal.innerHTML = `
        <div style="background:#ffffff;color:#0f172a;border-radius:16px;max-width:540px;width:100%;max-height:86vh;overflow-y:auto;padding:22px;box-shadow:0 20px 45px rgba(0,0,0,0.35);text-align:left;">
            <h2 id="multiplayer-results-title" style="margin:0 0 6px 0;font-size:1.35rem;">🏆 Risultati finali Multiplayer</h2>
            <p id="multiplayer-results-subtitle" style="margin:0 0 14px 0;color:#475569;font-size:0.95rem;"></p>
            <div id="multiplayer-results-list" style="display:flex;flex-direction:column;gap:8px;margin-bottom:18px;"></div>
            <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
                <button type="button" id="multiplayer-results-menu-btn" class="game-button">🏠 Torna al menu principale</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    return modal;
}

function mostraPopupClassificaFinaleMultiplayer(snapshotStanza, onTornaMenu) {
    const modal = assicuraPopupClassificaFinaleMultiplayer();
    const subtitleEl = document.getElementById("multiplayer-results-subtitle");
    const listEl = document.getElementById("multiplayer-results-list");
    const menuBtn = document.getElementById("multiplayer-results-menu-btn");

    const entries = Object.entries(snapshotStanza?.players || {})
        .map(([pid, p]) => ({
            pid,
            name: p?.name || "Giocatore",
            score: Number(p?.totalScore) || 0,
            topWords: Array.isArray(p?.topWords) ? p.topWords : []
        }))
        .sort((a, b) => b.score - a.score);

    const turniGiocati = TURNI_ONLINE_OPZIONI.includes(snapshotStanza?.meta?.maxTurns)
        ? snapshotStanza.meta.maxTurns
        : maxTurniOnline;

    if (subtitleEl) {
        subtitleEl.textContent = `Partita completata (${turniGiocati} turni) • ${entries.length} ${entries.length === 1 ? "giocatore" : "giocatori"}`;
    }

    if (listEl) {
        if (entries.length === 0) {
            listEl.innerHTML = `<p class="info">Nessun punteggio disponibile per questa partita.</p>`;
        } else {
            listEl.innerHTML = entries
                .map((p, idx) => {
                    const medaglia = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
                    const isMe = p.pid === playerId;
                    const migliore = p.topWords[0]?.word ? `${p.topWords[0].word} (${p.topWords[0].score ?? 0} pt)` : "-";
                    const bg = idx === 0
                        ? "#fef9c3"
                        : isMe
                            ? "#e0f2fe"
                            : "#f8fafc";
                    const border = idx === 0
                        ? "#eab308"
                        : isMe
                            ? "#0284c7"
                            : "#e2e8f0";

                    return `
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-radius:10px;background:${bg};border:1px solid ${border};">
                            <div>
                                <div style="font-weight:700;font-size:1rem;">${medaglia} ${p.name}${isMe ? " (Tu)" : ""}</div>
                                <div style="font-size:0.84rem;color:#475569;">Parola migliore: <strong>${migliore}</strong></div>
                            </div>
                            <div style="font-weight:800;font-size:1.1rem;white-space:nowrap;">${p.score} pt</div>
                        </div>
                    `;
                })
                .join("");
        }
    }

    if (menuBtn) {
        menuBtn.onclick = () => {
            modal.style.display = "none";
            if (typeof onTornaMenu === "function") {
                onTornaMenu();
            }
        };
    }

    const gameOverModal = document.getElementById("game-over-modal");
    if (gameOverModal) {
        gameOverModal.style.display = "none";
    }

    modal.style.display = "flex";
}

async function gestisciFinePartitaOnline() {
    if (popupFinaleMultiplayerMostrato) return;
    popupFinaleMultiplayerMostrato = true;

    const intermissionModal = document.getElementById("round-intermission-modal");
    if (intermissionModal) intermissionModal.style.display = "none";

    const roundBar = document.getElementById("online-round-bar");
    if (roundBar) roundBar.style.display = "none";

    const progressBar = document.getElementById("progress-bar");
    if (progressBar) {
        progressBar.classList.remove("timer-half", "timer-critical");
        progressBar.style.width = "0%";
    }

    const infoBar = document.getElementById("info-bar");
    if (infoBar) infoBar.style.display = "";

    const progressContainer = document.getElementById("progress-container");
    if (progressContainer) progressContainer.style.display = "";

    const roomIdDaChiudere = currentRoomId;
    const snapshotStanza = roomData
        ? JSON.parse(JSON.stringify(roomData))
        : null;

    if (!partitaOnlineRegistrataInClassifica && snapshotStanza?.players) {
        partitaOnlineRegistrataInClassifica = true;
        const categoriaMulti = maxTurniOnline === 6 ? "multi_6" : "multi_10";
        const topWordsLocali = estraiTop10ParoleLocali();
        const mioRecord = snapshotStanza.players[playerId];

        if (mioRecord) {
            const topWordsGiocatore = Array.isArray(mioRecord.topWords) && mioRecord.topWords.length > 0
                ? mioRecord.topWords
                : topWordsLocali;

            await inviaRecordClassificaOnline(categoriaMulti, {
                name: mioRecord.name || "Giocatore",
                score: mioRecord.totalScore || 0,
                topWords: topWordsGiocatore
            });
        }
    }

    puliziaLocalePostPartita();

    mostraPopupClassificaFinaleMultiplayer(snapshotStanza, () => {
        if (typeof mostraSchermataIniziale === "function") {
            mostraSchermataIniziale();
        }
        pianificaEliminazioneStanzaHost(roomIdDaChiudere, snapshotStanza);
    });
}

// ==========================================
// CLASSIFICA A FISARMONICA (SINGLE + MULTI)
// ==========================================
function normalizzaTopWordsRecord(record) {
    if (Array.isArray(record?.topWords) && record.topWords.length > 0) {
        return record.topWords
            .filter(w => w && w.word && isParolaValidaDizionario(w.word))
            .map(w => ({
                word: String(w.word).toUpperCase(),
                score: Number(w.score) || 0
            }))
            .sort((a, b) => (b.score || 0) - (a.score || 0))
            .slice(0, 10);
    }

    const raccolte = estraiTop10ParoleLocali();
    if (raccolte.length > 0) {
        return raccolte;
    }

    if (record?.bestWord && record.bestWord !== "-" && isParolaValidaDizionario(record.bestWord)) {
        return [{
            word: String(record.bestWord).toUpperCase(),
            score: Number(record.bestWordScore) || 0
        }];
    }

    return [];
}

async function inviaRecordClassificaOnline(categoriaKey, record) {
    const config = CATEGORIE_CLASSIFICA_ONLINE[categoriaKey];
    if (!config || !record) return;

    const score = Number(record.score) || 0;
    if (score <= 0) return;

    const nomePulito = String(record.name || "Giocatore").trim().slice(0, 20) || "Giocatore";
    const topWords = normalizzaTopWordsRecord(record);
    const listRef = ref(db, config.path);
    const nuovoRef = push(listRef);

    await set(nuovoRef, {
        name: nomePulito,
        score,
        bestWord: topWords[0]?.word || "-",
        bestWordScore: topWords[0]?.score ?? 0,
        topWords,
        createdAt: Date.now()
    });
}

function chiudiClassificaCategoriaAperta() {
    if (unsubscribeLeaderboardCategoria) {
        unsubscribeLeaderboardCategoria();
        unsubscribeLeaderboardCategoria = null;
    }
    categoriaClassificaAperta = null;
    recordClassificaApertoId = null;

    document.querySelectorAll(".leaderboard-category-btn").forEach(btn => {
        btn.classList.remove("is-active");
    });

    const panel = document.getElementById("online-selected-leaderboard-panel");
    if (panel) {
        panel.style.display = "none";
        panel.innerHTML = "";
    }
}

function renderizzaListaTop10ConTendina(panel, titolo, top10) {
    if (!panel) return;

    if (!top10 || top10.length === 0) {
        panel.innerHTML = `<h3>${titolo}</h3><p class="info">Nessun record registrato in questa categoria.</p>`;
        return;
    }

    const itemsHtml = top10
        .map((entry, idx) => {
            const medaglia = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
            const isOpen = recordClassificaApertoId === entry._rowId;
            const paroleRecord = Array.isArray(entry.topWords)
                ? entry.topWords.filter(w => w && w.word).slice(0, 10)
                : [];

            const paroleHtml = paroleRecord.length > 0
                ? `<ol class="record-top-words-list">${paroleRecord
                    .map((w, wIdx) => `<li><span><strong>#${wIdx + 1} ${w.word}</strong></span><span>${w.score ?? 0} pt</span></li>`)
                    .join("")}</ol>`
                : `<p class="record-top-words-empty">Nessuna parola salvata per questo record.</p>`;

            return `
                <li class="online-leaderboard-item ${isOpen ? "is-expanded" : ""}">
                    <button
                        type="button"
                        class="online-leaderboard-row-btn"
                        data-row-id="${entry._rowId}"
                        aria-expanded="${isOpen ? "true" : "false"}"
                    >
                        <span><strong>${medaglia} ${entry.name || "Giocatore"}</strong></span>
                        <span class="online-leaderboard-score-group">
                            <strong>${entry.score} pt</strong>
                            <span class="record-accordion-chevron">${isOpen ? "▲" : "▼"}</span>
                        </span>
                    </button>
                    <div class="record-top-words-drawer" ${isOpen ? "" : "hidden"}>
                        <div class="record-top-words-header">Top 10 parole della partita</div>
                        ${paroleHtml}
                    </div>
                </li>
            `;
        })
        .join("");

    panel.innerHTML = `
        <h3>${titolo}</h3>
        <ol class="online-leaderboard-list">${itemsHtml}</ol>
    `;

    panel.querySelectorAll(".online-leaderboard-row-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const clickedId = btn.dataset.rowId;
            recordClassificaApertoId = recordClassificaApertoId === clickedId ? null : clickedId;
            renderizzaListaTop10ConTendina(panel, titolo, top10);
        });
    });
}

function apriOChiudiCategoriaClassifica(categoriaKey) {
    const config = CATEGORIE_CLASSIFICA_ONLINE[categoriaKey];
    const panel = document.getElementById("online-selected-leaderboard-panel");
    if (!config || !panel) return;

    if (categoriaClassificaAperta === categoriaKey) {
        chiudiClassificaCategoriaAperta();
        return;
    }

    chiudiClassificaCategoriaAperta();
    categoriaClassificaAperta = categoriaKey;

    document.querySelectorAll(".leaderboard-category-btn").forEach(btn => {
        btn.classList.toggle("is-active", btn.dataset.lbKey === categoriaKey);
    });

    panel.style.display = "block";
    panel.innerHTML = `<h3>${config.titolo}</h3><p class="info">Caricamento classifica...</p>`;

    const q = query(ref(db, config.path), orderByChild("score"), limitToLast(25));
    unsubscribeLeaderboardCategoria = onValue(q, snapshot => {
        if (categoriaClassificaAperta !== categoriaKey) return;

        const rows = [];
        snapshot.forEach(child => {
            const val = child.val();
            if (val && typeof val.score === "number") {
                rows.push({
                    ...val,
                    _rowId: child.key || `${val.name || "p"}_${val.createdAt || rows.length}`
                });
            }
        });

        rows.sort((a, b) => (b.score || 0) - (a.score || 0) || (a.createdAt || 0) - (b.createdAt || 0));
        const top10 = rows.slice(0, 10);

        if (recordClassificaApertoId && !top10.some(item => item._rowId === recordClassificaApertoId)) {
            recordClassificaApertoId = null;
        }

        renderizzaListaTop10ConTendina(panel, config.titolo, top10);
    });
}

function collegaClassificaOnlineFisarmonica() {
    document.querySelectorAll(".leaderboard-category-btn").forEach(btn => {
        if (btn.dataset.lbBound === "true") return;
        btn.dataset.lbBound = "true";
        btn.addEventListener("click", () => {
            apriOChiudiCategoriaClassifica(btn.dataset.lbKey);
        });
    });

    const closeBtn = document.getElementById("close-leaderboard");
    if (closeBtn && closeBtn.dataset.lbCloseBound !== "true") {
        closeBtn.dataset.lbCloseBound = "true";
        closeBtn.addEventListener("click", () => {
            chiudiClassificaCategoriaAperta();
        });
    }

    if (!window.__lexicoSingleLbListenerAttached) {
        window.__lexicoSingleLbListenerAttached = true;
        window.addEventListener("lexico:singleplayer-game-over", event => {
            const detail = event.detail || {};
            if (detail.isMultiplayer || window.isPartitaOnlineAttiva) return;
            const diff = ["facile", "medio", "difficile", "estremo"].includes(detail.difficulty)
                ? detail.difficulty
                : "medio";
            inviaRecordClassificaOnline(`single_${diff}`, detail);
        });
    }
}

// ==========================================
// REGISTRAZIONE EVENTI MULTIPLAYER
// ==========================================
function registraEventiMultiplayer() {
    caricaNomeSalvato();
    collegaClassificaOnlineFisarmonica();
    assicuraPopupClassificaFinaleMultiplayer();

    document.getElementById("menu-multiplayer")?.addEventListener("click", () => {
        if (typeof validaNomePrimaDiGiocare === "function" && !validaNomePrimaDiGiocare()) return;
        apriLobbyOnline();
    });

    document.getElementById("close-online-lobby-modal")?.addEventListener("click", chiudiLobbyOnline);
    document.querySelectorAll(".turn-select-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const valore = parseInt(btn.dataset.turns || "10", 10);
            aggiornaStatoPulsantiTurniLobby(valore);
        });
    });

    document.getElementById("create-online-room")?.addEventListener("click", () => creaStanza());
    document.getElementById("start-online-game")?.addEventListener("click", avviaPartitaOnline);
    document.getElementById("leave-online-room")?.addEventListener("click", esciDallaStanza);
}

if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", registraEventiMultiplayer);
} else {
    registraEventiMultiplayer();
}