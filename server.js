const express = require('express');
const http = require('http');
const socketIo = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

app.use(express.static('public'));

// Helper: generate random room code (6 digit alfanumerik)
function generateRoomCode() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('create-room', () => {
        let roomCode = generateRoomCode();
        // Pastikan kode unik (jika sudah ada, generate ulang)
        while (io.sockets.adapter.rooms.has(roomCode)) {
            roomCode = generateRoomCode();
        }
        socket.join(roomCode);
        socket.emit('room-created', roomCode);
        console.log(`Room ${roomCode} created by ${socket.id}`);
    });

    socket.on('join-room', (roomCode) => {
    roomCode = roomCode.toUpperCase();
    if (!roomCode) return;

    const roomExists = io.sockets.adapter.rooms.has(roomCode);

    if (!roomExists) {
        socket.emit('room-not-found');
        return;
    }

    socket.join(roomCode);
    socket.emit('room-joined', roomCode);
    const participants = Array.from(io.sockets.adapter.rooms.get(roomCode) || []);
    socket.emit('participants', participants);
    socket.to(roomCode).emit('user-joined', socket.id);
    });

    // Audio streaming: terima chunk audio dari pengirim, relay ke semua orang di room (kecuali pengirim)
    socket.on('audio', (data) => {
        const room = Array.from(socket.rooms).find(r => r !== socket.id);
        if (room) {
            socket.to(room).emit('audio', data);
        }
    });

    // Event mulai bicara (indikator)
    socket.on('start-talking', () => {
        const room = Array.from(socket.rooms).find(r => r !== socket.id);
        if (room) {
            socket.to(room).emit('user-talking', socket.id);
        }
    });

    // Event berhenti bicara
    socket.on('stop-talking', () => {
        const room = Array.from(socket.rooms).find(r => r !== socket.id);
        if (room) {
            socket.to(room).emit('user-stopped', socket.id);
        }
    });

    socket.on('disconnecting', () => {
        console.log('User disconnected:', socket.id);
        // Broadcast ke semua room yang ditinggalkan
        const rooms = Array.from(socket.rooms);
        rooms.forEach(room => {
            if (room !== socket.id) {
                socket.to(room).emit('user-left', socket.id);
            }
        });
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
});