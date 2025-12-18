const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');

const app = express();
const port = process.env.PORT || 3000;

// ENV
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '123';

// MIDDLEWARE
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// DB POOL
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: process.env.DB_PORT
});

console.log("MySQL pool created");

// -------------------- HELPERS --------------------

function randFloat(min, max, decimals = 1) {
  const v = Math.random() * (max - min) + min;
  return Number(v.toFixed(decimals));
}

const TEST_DEFINITIONS = {
  "CBC": {
    displayName: "Complete Blood Count (CBC)",
    fields: [
      { name: "Hemoglobin", unit: "g/dL", refLow: 12, refHigh: 16 },
      { name: "RBC", unit: "Million/µL", refLow: 4.0, refHigh: 5.5 },
      { name: "WBC", unit: "×10^3/µL", refLow: 4.0, refHigh: 11.0 },
      { name: "Platelets", unit: "×10^3/µL", refLow: 150, refHigh: 450 }
    ]
  }
};

function generateResultsForTest(testName) {
  const def = TEST_DEFINITIONS[testName];
  if (!def) return null;

  return {
    displayName: def.displayName,
    fields: def.fields.map(f => ({
      name: f.name,
      value: randFloat(f.refLow, f.refHigh),
      unit: f.unit,
      reference: `${f.refLow} - ${f.refHigh}`
    }))
  };
}

// -------------------- ROOT --------------------

app.get('/', (req, res) => {
  res.json({ message: "Backend running successfully" });
});

// -------------------- PATIENTS --------------------

app.post('/api/patients', async (req, res) => {
  const { name, gender, age, phone, address, password } = req.body;
  if (!name || !gender || !age || !phone || !address || !password)
    return res.status(400).json({ message: "All fields required" });

  try {
    const [r] = await pool.execute(
      `INSERT INTO patients (name, gender, age, phone, address, password, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [name, gender, age, phone, address, password]
    );
    res.json({ message: "Patient registered", patientId: r.insertId });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post('/api/patients/login', async (req, res) => {
  const { phone, password } = req.body;
  try {
    const [rows] = await pool.execute(
      `SELECT * FROM patients WHERE phone=? AND password=? AND is_active=1`,
      [phone, password]
    );
    if (!rows.length) return res.status(401).json({ message: "Invalid credentials" });
    res.json({ patient: rows[0] });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// -------------------- DOCTORS --------------------

app.post('/api/doctors/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const [rows] = await pool.execute(
      `SELECT * FROM doctors WHERE email=? AND password=? AND isActive=1`,
      [email, password]
    );
    if (!rows.length) return res.status(401).json({ message: "Invalid credentials" });
    res.json({ doctor: rows[0] });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// -------------------- ADMIN --------------------

app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;
  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD)
    return res.json({ message: "Admin login successful" });
  res.status(401).json({ message: "Invalid Admin Credentials" });
});

app.get('/api/admin/stats', async (req, res) => {
  try {
    const [[d]] = await pool.execute(`SELECT COUNT(*) total FROM doctors WHERE isActive=1`);
    const [[p]] = await pool.execute(`SELECT COUNT(*) total FROM patients WHERE is_active=1`);
    const [[a]] = await pool.execute(`SELECT COUNT(*) total FROM appointments WHERE status='Pending'`);

    res.json({
      totalDoctors: d.total,
      totalPatients: p.total,
      pendingAppointments: a.total
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// -------------------- LAB ORDER COMPLETE --------------------

app.put('/api/admin/laborders/:id/complete', async (req, res) => {
  const orderId = req.params.id;

  try {
    const [r] = await pool.execute(
      `UPDATE lab_orders
       SET status='Completed', report_date=NOW(), document_link='/reports/view'
       WHERE order_id=?`,
      [orderId]
    );

    if (!r.affectedRows) return res.status(404).json({ message: "Order not found" });
    res.json({ message: "Lab order completed" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// -------------------- REPORT API (NO EJS) --------------------

app.get('/reports/view', async (req, res) => {
  const orderId = req.query.order_id;
  if (!orderId) return res.status(400).json({ message: "order_id required" });

  try {
    const [rows] = await pool.execute(
      `SELECT lo.*, p.name patientName, p.age, d.name doctorName
       FROM lab_orders lo
       JOIN patients p ON p.patient_id=lo.patient_id
       JOIN doctors d ON d.doctor_id=lo.doctor_id
       WHERE lo.order_id=?`,
      [orderId]
    );

    if (!rows.length) return res.status(404).json({ message: "Report not found" });

    const gen = generateResultsForTest(rows[0].test_name);

    res.json({
      report: rows[0],
      test: gen
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// -------------------- FORGOT PASSWORD (FIXED) --------------------

app.post('/forgot-password', async (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ message: "Phone required" });

  try {
    const [rows] = await pool.execute(
      `SELECT patient_id FROM patients WHERE phone=? AND is_active=1`,
      [phone]
    );
    if (!rows.length) return res.status(404).json({ message: "Not found" });

    res.json({ message: "OTP sent (mock)" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// -------------------- EXPORT --------------------

module.exports = app;
