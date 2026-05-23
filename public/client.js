// global variabel
let socket;
let currentRoom = null;
let audioContext = null;
let mediaStream = null;
let sourceNode = null;
let processorNode = null;
let isCapturing = false;
let audioQueue = [];
let isPlaying = false;
let currentPlaySource = null;
let mySocketId = null;

// DOM elements
const landingPage = document.getElementById('landingPage');
const roomPage = document.getElementById('roomPage');
const createBtn = document.getElementById('createBtn');
const joinBtn = document.getElementById('joinBtn');
const joinCodeInput = document.getElementById('joinCodeInput');
const roomCodeDisplay = document.getElementById('roomCodeDisplay');
const copyCodeBtn = document.getElementById('copyCodeBtn');
const leaveBtn = document.getElementById('leaveBtn');
const pttButton = document.getElementById('pttButton');
const talkingIndicator = document.getElementById('talkingIndicator');
const participantsList = document.getElementById('participantsList');
const connectionStatusSpan = document.getElementById('connectionStatus');

// Inisialisasi socket
socket = io(window.location.origin);

socket.on('connect', () => {
    console.log('Socket connected', socket.id);
    mySocketId = socket.id;
    updateConnectionStatus(true);
});

socket.on('disconnect', () => {
    updateConnectionStatus(false);
    alert('Koneksi terputus. Refresh halaman untuk mencoba lagi.');
});

// Event untuk room
socket.on('room-created', (roomCode) => {
    currentRoom = roomCode;
    enterRoomUI(roomCode);
});

socket.on('room-joined', (roomCode) => {
    currentRoom = roomCode;
    enterRoomUI(roomCode);
});

socket.on('room-not-found', () => {
    alert('Room tidak ditemukan');
});

socket.on('participants', (participants) => {
    updateParticipantsList(participants);
});

socket.on('user-joined', (userId) => {
    addParticipantToList(userId);
    showTemporaryMessage(`${userId.slice(0,6)} bergabung`);
});

socket.on('user-left', (userId) => {
    removeParticipantFromList(userId);
    showTemporaryMessage(`${userId.slice(0,6)} meninggalkan ruang`);
});

// Indikator bicara
socket.on('user-talking', (userId) => {
    if (userId === mySocketId) return;
    talkingIndicator.innerHTML = `🎤 ${userId.slice(0,6)} sedang bicara...`;
    talkingIndicator.style.background = '#e67e22';
});

socket.on('user-stopped', (userId) => {
    if (userId === mySocketId) return;
    talkingIndicator.innerHTML = '🔇 Tidak ada yang bicara';
    talkingIndicator.style.background = '#1e2a36';
});

// Menerima audio chunk
socket.on('audio', async (audioData) => {
    console.log("Menerima audio");
    if (!audioContext || audioContext.state !== 'running') return;
    const float32 = new Float32Array(audioData);
    enqueueAudio(float32);
});

// --- Fungsi UI ---
function updateConnectionStatus(connected) {
    if (connected) {
        connectionStatusSpan.innerHTML = '🟢 Terhubung ke server';
    } else {
        connectionStatusSpan.innerHTML = '🔴 Koneksi putus';
    }
}

function enterRoomUI(roomCode) {
    landingPage.style.display = 'none';
    roomPage.style.display = 'block';
    roomCodeDisplay.innerText = roomCode;
    // Reset peserta
    participantsList.innerHTML = '';
    // Inisialisasi AudioContext & izin mic (butuh interaksi user, bisa dilakukan saat pertama tekan PTT)
    initAudioSystem();
}

function showTemporaryMessage(msg) {
    const original = talkingIndicator.innerHTML;
    talkingIndicator.innerHTML = `ℹ️ ${msg}`;
    setTimeout(() => {
        if (talkingIndicator.innerHTML.includes(msg)) {
            talkingIndicator.innerHTML = original;
        }
    }, 2000);
}

function updateParticipantsList(participants) {
    participantsList.innerHTML = '';
    participants.forEach(id => {
        addParticipantToList(id);
    });
}

function addParticipantToList(userId) {
    // hindari duplikat
    if (document.getElementById(`user-${userId}`)) return;
    const li = document.createElement('li');
    li.id = `user-${userId}`;
    li.innerText = userId.slice(0,6);
    participantsList.appendChild(li);
}

function removeParticipantFromList(userId) {
    const el = document.getElementById(`user-${userId}`);
    if (el) el.remove();
}

// --- Audio System ---
async function initAudioSystem() {
    if (audioContext) return;
    try {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        // Minta izin microphone (disimpan stream-nya)
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStream = stream;
        
        // Buat source dari mic
        sourceNode = audioContext.createMediaStreamSource(stream);
        processorNode = audioContext.createScriptProcessor(2048, 1, 1);
        
        // Hubungkan: source -> processor (jangan ke destination agar tidak feedback)
        sourceNode.connect(processorNode);
        processorNode.connect(audioContext.destination);
        // processor tidak perlu terhubung ke destination
        
        // Event capture audio (hanya jika isCapturing true)
        processorNode.onaudioprocess = (event) => {
            if (!isCapturing) return;
            const inputBuffer = event.inputBuffer;
            const channelData = inputBuffer.getChannelData(0);
            // Kirim salinan data (Float32Array) ke server
            const copy = new Float32Array(channelData.length);
            copy.set(channelData);
            console.log("Mengirim audio...");
            socket.emit('audio', Array.from(copy));
        };
        
        // AudioContext perlu di-resume oleh user gesture. Nanti di PTT pertama kali
        console.log('Audio system ready, context suspended');
    } catch (err) {
        console.error('Gagal akses mic:', err);
        alert('Tidak dapat mengakses mikrofon. Periksa izin browser.');
    }
}

// Queue playback untuk menerima suara dari orang lain
function enqueueAudio(float32Data) {
    audioQueue.push(float32Data);
    if (!isPlaying) {
        playNextInQueue();
    }
}

function playNextInQueue() {
    if (audioQueue.length === 0) {
        isPlaying = false;
        return;
    }
    isPlaying = true;
    const audioData = audioQueue.shift();
    if (!audioContext || audioContext.state !== 'running') {
        // coba resume jika suspended
        if (audioContext && audioContext.state === 'suspended') {
            audioContext.resume().then(() => playBuffer(audioData)).catch(e=>console.warn);
        } else {
            isPlaying = false;
        }
        return;
    }
    playBuffer(audioData);
}

function playBuffer(float32Array) {
    if (!audioContext) return;
    // Buat AudioBuffer dengan sample rate yang sama dengan context
    const buffer = audioContext.createBuffer(1, float32Array.length, audioContext.sampleRate);
    buffer.copyToChannel(float32Array, 0);
    
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);
    source.onended = () => {
        if (currentPlaySource === source) currentPlaySource = null;
        playNextInQueue();
    };
    currentPlaySource = source;
    source.start();
}

// --- Push to Talk logic ---
let isPttActive = false;

pttButton.addEventListener('mousedown', startTalking);
pttButton.addEventListener('mouseup', stopTalking);
pttButton.addEventListener('mouseleave', stopTalking);
// Untuk touch device
pttButton.addEventListener('touchstart', startTalking);
pttButton.addEventListener('touchend', stopTalking);

async function startTalking(e) {
    e.preventDefault();
    if (isPttActive) return;
    // Pastikan AudioContext running (karena butuh gesture user)
    if (audioContext && audioContext.state === 'suspended') {
        await audioContext.resume();
    }
    if (!audioContext || !mediaStream) {
        alert('Sistem audio belum siap. Coba lagi.');
        return;
    }
    isCapturing = true;
    isPttActive = true;
    pttButton.style.background = "#c0392b";
    pttButton.innerText = "🔴 BICARA... (LEPASKAN)";
    // Kirim signal start talking ke room
    socket.emit('start-talking');
}

function stopTalking(e) {
    if (!isPttActive) return;
    isCapturing = false;
    isPttActive = false;
    pttButton.style.background = "#e74c3c";
    pttButton.innerText = "🔴 TEKAN & TAHAN UNTUK BICARA";
    socket.emit('stop-talking');
}

// --- Event handling UI ---
createBtn.onclick = () => {
    socket.emit('create-room');
};

joinBtn.onclick = () => {
    let code = joinCodeInput.value.trim().toUpperCase();
    if (code.length !== 6) {
        alert('Kode harus 6 digit (huruf/angka)');
        return;
    }
    socket.emit('join-room', code);
};

copyCodeBtn.onclick = () => {
    if (currentRoom) {
        navigator.clipboard.writeText(currentRoom);
        alert('Kode disalin: ' + currentRoom);
    }
};

leaveBtn.onclick = () => {
    if (confirm('Keluar ruang?')) {
        // Matikan semua audio
        if (audioContext) {
            audioContext.close().catch(console.warn);
            audioContext = null;
        }
        if (mediaStream) {
            mediaStream.getTracks().forEach(track => track.stop());
        }
        socket.disconnect();
        window.location.reload(); // refresh untuk kembali ke landing
    }
};

// Bersihkan queue jika halaman ditutup
window.addEventListener('beforeunload', () => {
    if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
    }
    if (audioContext) {
        audioContext.close();
    }
});