const express = require('express');
const mysql = require('mysql2');
const bodyParser = require('body-parser');
const session = require('express-session');
const path = require('path');
const app = express();

// 1. SETTING VIEW ENGINE & MIDDLEWARE
app.set('view engine', 'ejs');
app.use(bodyParser.urlencoded({ extended: true }));
app.use('/gambar', express.static(path.join(__dirname, 'gambar')));

app.use(session({
    secret: 'dishub-kendal-secret',
    resave: false,
    saveUninitialized: true
}));

// 2. KONEKSI DATABASE
const db = mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: '', 
    database: 'db_uji_kir'
});

db.connect(err => {
    if (err) {
        console.error('❌ Database gagal konek! Pastikan MySQL XAMPP ON.');
        return;
    }
    console.log('✅ Terhubung ke Database Dishub Kendal!');
});

// Middleware Cek Login
const checkLogin = (req, res, next) => {
    if (req.session.user) {
        next();
    } else {
        res.redirect('/login');
    }
};

// --- ALUR MASYARAKAT: PENDAFTARAN & CEK STATUS ---

app.get('/', (req, res) => {
    res.render('pendaftaran', { pesan: null });
});

app.get('/cek-status', (req, res) => {
    res.render('cek_status', { dataUji: null, pesan: null });
});

app.post('/cek-status', (req, res) => {
    const nopol = req.body.no_polisi;
    const sql = `SELECT k.*, u.tgl_uji, u.hasil_uji, u.masa_berlaku 
                 FROM kendaraan k 
                 JOIN pengujian u ON k.id_kendaraan = u.id_kendaraan 
                 WHERE k.no_polisi = ? ORDER BY u.tgl_uji DESC LIMIT 1`;
    db.query(sql, [nopol], (err, results) => {
        if (err) throw err;
        if (results.length > 0) {
            res.render('cek_status', { dataUji: results[0], pesan: null });
        } else {
            res.render('cek_status', { dataUji: null, pesan: 'Data tidak ditemukan.' });
        }
    });
});

app.post('/daftar/kirim', (req, res) => {
    const { nama_pemohon, nomor_hp, no_polisi, jenis_kendaraan, jenis_layanan, alamat, rencana_tgl_uji } = req.body;
    const sql = `INSERT INTO pendaftaran (nama_pemohon, nomor_hp, no_polisi, jenis_kendaraan, jenis_layanan, alamat, rencana_tgl_uji, status) VALUES (?, ?, ?, ?, ?, ?, ?, "Menunggu")`;
    db.query(sql, [nama_pemohon, nomor_hp, no_polisi, jenis_kendaraan, jenis_layanan, alamat, rencana_tgl_uji], (err) => {
        if (err) return res.render('pendaftaran', { pesan: 'Gagal mendaftar.' });
        res.render('pendaftaran', { pesan: 'Pendaftaran Berhasil!' });
    });
});

// --- ALUR ADMIN: DASHBOARD (DENGAN STATISTIK) ---

app.get('/admin', checkLogin, (req, res) => {
    // Query 1: Data Kendaraan
    const sqlKendaraan = `
        SELECT k.*, 
        (SELECT hasil_uji FROM pengujian WHERE id_kendaraan = k.id_kendaraan ORDER BY tgl_uji DESC LIMIT 1) AS status_uji
        FROM kendaraan k`;

    // Query 2: Statistik Ringkas
    const sqlStats = `
        SELECT 
            (SELECT COUNT(*) FROM kendaraan) as total_kendaraan,
            (SELECT COUNT(*) FROM pengujian WHERE hasil_uji = 'Lulus') as total_lulus,
            (SELECT COUNT(*) FROM pengujian WHERE hasil_uji = 'Gagal') as total_gagal
    `;
    
    db.query(sqlKendaraan, (err, kendaraan) => {
        if (err) throw err;
        db.query(sqlStats, (err, stats) => {
            if (err) throw err;
            res.render('index', { 
                kendaraan: kendaraan, 
                stats: stats[0], 
                user: req.session.user 
            });
        });
    });
});

// LOGIN & LOGOUT
app.get('/login', (req, res) => {
    res.render('login', { pesan: null });
});

app.post('/login', (req, res) => {
    const { username, password } = req.body;
    db.query('SELECT * FROM users WHERE username = ? AND password = ?', [username, password], (err, results) => {
        if (err) throw err;
        if (results.length > 0) {
            req.session.user = results[0];
            res.redirect('/admin');
        } else {
            res.render('login', { pesan: 'Username atau Password Salah!' });
        }
    });
});

app.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/login');
});

// --- MANAJEMEN DATA ---

app.get('/hapus/:id', checkLogin, (req, res) => {
    const id = req.params.id;
    db.query('DELETE FROM kendaraan WHERE id_kendaraan = ?', [id], (err) => {
        if (err) return res.send("<script>alert('Gagal! Data terikat riwayat uji.'); window.location='/admin';</script>");
        res.redirect('/admin');
    });
});

app.get('/edit/:id', checkLogin, (req, res) => {
    const id = req.params.id;
    db.query('SELECT * FROM kendaraan WHERE id_kendaraan = ?', [id], (err, results) => {
        if (err) throw err;
        res.render('edit', { k: results[0], user: req.session.user });
    });
});

app.post('/update/:id', checkLogin, (req, res) => {
    const id = req.params.id;
    const { no_polisi, jenis_kendaraan, nama_pemilik, tahun_kendaraan } = req.body;
    db.query('UPDATE kendaraan SET no_polisi=?, jenis_kendaraan=?, nama_pemilik=?, tahun_kendaraan=? WHERE id_kendaraan=?', 
    [no_polisi, jenis_kendaraan, nama_pemilik, tahun_kendaraan, id], () => {
        res.redirect('/admin');
    });
});

// --- PENDAFTARAN & PENGUJIAN ---

app.get('/admin/pendaftaran', checkLogin, (req, res) => {
    db.query('SELECT * FROM pendaftaran ORDER BY id_daftar DESC', (err, results) => {
        if (err) throw err;
        res.render('admin_pendaftaran', { pendaftar: results, user: req.session.user });
    });
});

app.post('/admin/pendaftaran/status/:id', checkLogin, (req, res) => {
    const id = req.params.id;
    const { status } = req.body;
    db.query('UPDATE pendaftaran SET status = ? WHERE id_daftar = ?', [status, id], () => {
        if (status === 'Disetujui') {
            db.query('SELECT * FROM pendaftaran WHERE id_daftar = ?', [id], (err, results) => {
                const p = results[0];
                db.query('INSERT INTO kendaraan (no_polisi, jenis_kendaraan, nama_pemilik, tahun_kendaraan) VALUES (?, ?, ?, ?)', 
                [p.no_polisi, p.jenis_kendaraan, p.nama_pemohon, new Date().getFullYear()], () => {
                    res.redirect('/admin/pendaftaran');
                });
            });
        } else {
            res.redirect('/admin/pendaftaran');
        }
    });
});

app.get('/uji/:id', checkLogin, (req, res) => {
    const id = req.params.id;
    db.query('SELECT * FROM kendaraan WHERE id_kendaraan = ?', [id], (err, k) => {
        db.query('SELECT * FROM pengujian WHERE id_kendaraan = ? ORDER BY tgl_uji DESC', [id], (err, riwayat) => {
            res.render('uji', { k: k[0], riwayat: riwayat, user: req.session.user });
        });
    });
});

app.post('/uji/simpan/:id', checkLogin, (req, res) => {
    const id_kendaraan = req.params.id;
    const { tgl_uji, hasil_uji, masa_berlaku, keterangan } = req.body;
    db.query('INSERT INTO pengujian (id_kendaraan, tgl_uji, hasil_uji, masa_berlaku, keterangan) VALUES (?, ?, ?, ?, ?)', 
    [id_kendaraan, tgl_uji, hasil_uji, masa_berlaku, keterangan], (err) => {
        if (err) throw err;
        res.redirect('/admin'); 
    });
});

// --- FITUR RIWAYAT ---

app.get('/admin/riwayat', checkLogin, (req, res) => {
    const sql = `
        SELECT u.*, k.no_polisi, k.nama_pemilik, k.jenis_kendaraan 
        FROM pengujian u 
        JOIN kendaraan k ON u.id_kendaraan = k.id_kendaraan 
        ORDER BY u.tgl_uji DESC
    `;
    db.query(sql, (err, results) => {
        if (err) throw err;
        res.render('riwayat', { riwayat: results, user: req.session.user });
    });
});

app.get('/admin/cetak/:id', checkLogin, (req, res) => {
    const id = req.params.id;
    res.send(`<script>alert('Cetak ID #${id} segera hadir!'); window.location='/admin/riwayat';</script>`);
});

app.listen(3000, () => {
    console.log('🚀 Web Dishub Kendal Aktif di http://localhost:3000');
});