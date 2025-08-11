const express = require('express');
const app = express();
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const multer = require('multer');
const bodyParser = require('body-parser');
const fs = require('fs');
const session = require('express-session');
const PORT = process.env.PORT || 3000;

const db = new sqlite3.Database('./monster.db');

// Ensure tables and columns exist
db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      ssn TEXT,
      address TEXT,
      picture TEXT,
      prize TEXT
    )
  `, () => {
    // Add registration_date column if missing
    db.all("PRAGMA table_info(users);", (err, columns) => {
      const hasColumn = columns.some(col => col.name === 'registration_date');
      if (!hasColumn) {
        db.run("ALTER TABLE users ADD COLUMN registration_date TEXT");
      }
    });
  });
});

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS prizes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      quantity INTEGER NOT NULL
    )
  `);
  db.all('SELECT COUNT(*) as count FROM prizes', (err, rows) => {
    if (!err && rows[0].count === 0) {
      const stmt = db.prepare("INSERT INTO prizes (name, quantity) VALUES (?, ?)");
      stmt.run('VIP Tickets', 10);
      stmt.run('Monster Shrink', 8);
      stmt.run('GoPro', 5);
      stmt.run('Speakers', 7);
      stmt.run('Good Luck', 20);
      stmt.finalize();
    }
  });
});

db.configure('busyTimeout', 5000);
db.run('PRAGMA journal_mode = WAL;');

app.use(express.static(path.join(__dirname, 'public')));
app.use(bodyParser.urlencoded({ extended: true }));
app.use(session({ secret: 'secret', resave: false, saveUninitialized: true }));

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'public/uploads/'),
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage, limits: { fileSize: 2 * 1024 * 1024 } });

// Routes
app.get('/terms', (req, res) => {
  res.render('terms');
});

app.post('/terms', (req, res) => {
  if (req.body.agree) {
    req.session.termsAccepted = true;
    return res.redirect('/register');
  }
  return res.redirect('/terms');
});

app.get('/', (req, res) => res.redirect('/terms'));

app.get('/register', (req, res) => {
  if (!req.session.termsAccepted) return res.redirect('/terms');
  res.render('register', { error: null });
});

app.post('/register', upload.single('photo'), (req, res) => {
  const { name, phone, ssn, address } = req.body;
  const photo = req.file ? req.file.filename : null;
  const registrationDate = new Date().toISOString();
  if (!name || !phone || !ssn || !address || !photo) {
    return res.render('register', { error: 'All fields are required!' });
  }
  if (phone.length !== 11 || ssn.length !== 14) {
    return res.render('register', { error: 'Phone must be 11 digits and National ID 14 digits!' });
  }
  db.get('SELECT * FROM users WHERE phone = ? OR ssn = ?', [phone, ssn], (err, row) => {
    if (row) {
      req.session.userId = row.id;
      if (row.prize && row.prize !== '') {
        return res.render('register', { error: 'You already played and won a prize!' });
      }
      return res.redirect('/play');
    }
    db.run('INSERT INTO users (name, phone, ssn, address, picture, prize, registration_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [name, phone, ssn, address, photo, '', registrationDate], function (err) {
        if (err) {
          console.error(err);
          return res.render('register', { error: 'Failed to register. Please try again.' });
        }
        req.session.userId = this.lastID;
        res.redirect('/play');
    });
  });
});

app.get('/play', (req, res) => {
  const userId = req.session.userId;
  if (!userId) return res.redirect('/register');
  db.get('SELECT * FROM users WHERE id = ?', [userId], (err, user) => {
    if (!user) return res.redirect('/register');
    if (user.prize) return res.redirect('/result');
    res.render('index');
  });
});

app.get('/result', (req, res) => {
  const userId = req.session.userId;
  if (!userId) return res.redirect('/register');
  db.get('SELECT * FROM users WHERE id = ?', [userId], (err, user) => {
    if (!user || !user.prize) return res.redirect('/play');
    res.send(`<h1>You already won: ${user.prize}</h1><a href="/play">Back</a>`);
  });
});

app.get('/spin', (req, res) => {
  const userId = req.session.userId;
  if (!userId) return res.status(403).json({ error: 'Unauthorized' });

  db.get('SELECT * FROM users WHERE id = ?', [userId], (err, user) => {
    if (err || !user) return res.status(500).json({ error: 'User not found' });
    if (user.prize) return res.json({ prize: user.prize }); // already spun

    db.all('SELECT * FROM prizes WHERE quantity > 0', [], (err, prizes) => {
      if (err || !prizes.length) return res.json({ prize: null });

      const prize = prizes[Math.floor(Math.random() * prizes.length)];
      db.run('UPDATE prizes SET quantity = quantity - 1 WHERE id = ?', [prize.id]);
      db.run('UPDATE users SET prize = ? WHERE id = ?', [prize.name, userId]);
      res.json({ prize: prize.name });
    });
  });
});

// Admin Panel
app.get('/admin', (req, res) => res.render('admin_login', { error: null }));

app.post('/admin', (req, res) => {
  const { username, password } = req.body;
  if (username === 'MonsterDBP' && password === '#MonsterDBP@123') {
    req.session.admin = true;
    return res.redirect('/admin/prizes');
  } else if (username === 'MonsterDashBoard' && password === '1MonsterDashBoard@users1') {
    req.session.admin = true;
    return res.redirect('/admin/users');
  }
  res.render('admin_login', { error: 'Invalid credentials' });
});

app.get('/admin/prizes', (req, res) => {
  if (!req.session.admin) return res.redirect('/admin');
  db.all('SELECT * FROM prizes', [], (err, prizes) => {
    if (err) return res.status(500).send('Database error');
    res.render('admin_prizes', { prizes });
  });
});

app.post('/admin/update-prizes', (req, res) => {
  if (!req.session.admin) return res.redirect('/admin');
  db.all('SELECT * FROM prizes', [], (err, prizes) => {
    prizes.forEach(p => {
      const quantity = req.body['quantity_' + p.id];
      if (quantity !== undefined) {
        db.run('UPDATE prizes SET quantity = ? WHERE id = ?', [quantity, p.id]);
      }
    });
    res.redirect('/admin/prizes');
  });
});

app.get('/admin/users', (req, res) => {
  if (!req.session.admin) return res.redirect('/admin');
  db.all('SELECT * FROM users', [], (err, users) => {
    if (err) return res.status(500).send('Database error');
    res.render('admin_users', { users });
  });
});

app.post('/admin/delete-user/:id', (req, res) => {
  if (!req.session.admin) return res.redirect('/admin');
  if (req.body.confirm_password === '1111') {
    db.get('SELECT picture FROM users WHERE id = ?', [req.params.id], (err, row) => {
      if (row && row.picture) {
        const filePath = path.join(__dirname, 'public/uploads', row.picture);
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      }
      db.run('DELETE FROM users WHERE id = ?', [req.params.id], () => res.redirect('/admin/users'));
    });
  } else {
    res.redirect('/admin/users');
  }
});

app.get('/admin/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/admin');
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
