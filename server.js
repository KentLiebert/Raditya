const express = require('express');
const cors = require('cors');
const fs = require('fs');
const app = express();

app.use(cors());
app.use(express.json());

// Mengizinkan parsing teks mentah untuk CSV input
app.use(express.text({ type: 'text/csv' }));

const DB_FILE = './database.json';
const readData = () => JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));

// 1. Endpoint mengambil data alternatif (Dapat diakses oleh semua role)
app.get('/api/alternatif', (req, res) => {
    try {
        res.json(readData());
    } catch (error) {
        res.status(500).json({ error: 'Gagal membaca database lokal' });
    }
});

// 2. Endpoint Tambah Data CSV (Proteksi Ketat: Hanya Petugas Data)
app.post('/api/upload-csv', (req, res) => {
    const { role } = req.query;
    if (role !== 'petugas') {
        return res.status(403).json({ error: 'Akses Ditolak: Hanya Petugas Data yang diizinkan mengelola data alternatif!' });
    }

    const rows = req.body.split('\n');
    let currentData = readData();

    rows.forEach(row => {
        if(row.trim() !== "") {
            const cols = row.split(',');
            if(cols.length >= 5) {
                currentData.push({
                    name: cols[0].trim(),
                    data: [parseFloat(cols[1]), parseFloat(cols[2]), parseFloat(cols[3]), parseFloat(cols[4])]
                });
            }
        }
    });

    fs.writeFileSync(DB_FILE, JSON.stringify(currentData, null, 2));
    res.json({ message: 'Data CSV sukses dimasukkan ke sistem oleh Petugas Data!', total: currentData.length });
});

// 3. Calculation Module Engine - TOPSIS (Proteksi Ketat: Hanya Verifikator)
app.post('/api/calculate', (req, res) => {
    const { role, bobot } = req.body; 
    if (role !== 'verifikator') {
        return res.status(403).json({ error: 'Akses Ditolak: Hanya Verifikator yang berhak menjalankan Calculation Module!' });
    }

    const dataset = readData();
    if (dataset.length === 0) return res.status(400).json({ error: 'Data alternatif kosong' });

    const kriteriaSifat = ['min', 'max', 'max', 'max']; // C1: Cost, C2-C4: Benefit
    let nAlt = dataset.length;
    let nKrit = bobot.length;

    // Tahap 1: Pembagi Euclidean untuk Normalisasi
    let pembagi = Array(nKrit).fill(0);
    for (let j = 0; j < nKrit; j++) {
        let sum = 0;
        for (let i = 0; i < nAlt; i++) { sum += Math.pow(dataset[i].data[j], 2); }
        pembagi[j] = Math.sqrt(sum);
    }

    // Tahap 2: Pembentukan Matriks Ternormalisasi Terbobot
    let matriksTerbobot = [];
    for (let i = 0; i < nAlt; i++) {
        let baris = [];
        for (let j = 0; j < nKrit; j++) {
            let nilaiNormalisasi = pembagi[j] === 0 ? 0 : dataset[i].data[j] / pembagi[j];
            baris.push(nilaiNormalisasi * bobot[j]);
        }
        matriksTerbobot.push(baris);
    }

    // Tahap 3: Menentukan Solusi Ideal Positif (A+) & Negatif (A-)
    let A_pos = []; let A_neg = [];
    for (let j = 0; j < nKrit; j++) {
        let kolomVal = matriksTerbobot.map(b => b[j]);
        if (kriteriaSifat[j] === 'max') {
            A_pos.push(Math.max(...kolomVal)); A_neg.push(Math.min(...kolomVal));
        } else {
            A_pos.push(Math.min(...kolomVal)); A_neg.push(Math.max(...kolomVal));
        }
    }

    // Tahap 4: Menghitung Jarak Solusi Kedekatan & Nilai Preferensi Akhir (V)
    let hasilAkhir = [];
    for (let i = 0; i < nAlt; i++) {
        let d_pos = 0; let d_neg = 0;
        for (let j = 0; j < nKrit; j++) {
            d_pos += Math.pow(matriksTerbobot[i][j] - A_pos[j], 2);
            d_neg += Math.pow(matriksTerbobot[i][j] - A_neg[j], 2);
        }
        d_pos = Math.sqrt(d_pos); d_neg = Math.sqrt(d_neg);
        
        let V_i = (d_pos + d_neg) === 0 ? 0 : d_neg / (d_pos + d_neg);
        hasilAkhir.push({ name: dataset[i].name, score: V_i });
    }

    // Tahap 5: Sorting Berdasarkan Ranking Nilai Tertinggi
    hasilAkhir.sort((a, b) => b.score - a.score);
    res.json(hasilAkhir);
});

app.listen(3000, () => console.log('Backend Server SPK aktif di http://localhost:3000'));
