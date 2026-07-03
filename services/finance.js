/**
 * services/finance.js
 * ============================================================
 * บริการจัดการข้อมูลการเงิน (Finance Service)
 * - CRUD สำหรับรายรับ-รายจ่าย
 * - สรุปรายวัน / รายสัปดาห์ / รายเดือน
 * - งบประมาณ (Budget)
 * - แนวโน้ม (Trend)
 * ============================================================
 */

const db = require('../database/db');

// =============================================
// Utility: สร้างวันที่ในเขตเวลากรุงเทพ
// =============================================

/**
 * ดึงวันที่ปัจจุบันในเขตเวลา Asia/Bangkok
 * @returns {string} วันที่ในรูปแบบ YYYY-MM-DD
 */
function getTodayBangkok() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
}

/**
 * ดึงวันแรกของสัปดาห์ (จันทร์) ในเขตเวลา Bangkok
 * @returns {string} วันที่ในรูปแบบ YYYY-MM-DD
 */
function getWeekStartBangkok() {
  const now = new Date();
  const bangkokStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  const bangkokDate = new Date(bangkokStr + 'T00:00:00');
  const day = bangkokDate.getDay(); // 0=อาทิตย์, 1=จันทร์, ...
  const diff = day === 0 ? 6 : day - 1; // ปรับให้จันทร์เป็นวันแรก
  bangkokDate.setDate(bangkokDate.getDate() - diff);
  return bangkokDate.toLocaleDateString('en-CA');
}

/**
 * ดึงปีและเดือนปัจจุบันในเขตเวลา Bangkok
 * @returns {{ year: number, month: number }}
 */
function getCurrentYearMonth() {
  const now = new Date();
  const parts = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }).split('-');
  return { year: parseInt(parts[0]), month: parseInt(parts[1]) };
}

// =============================================
// CRUD Operations
// =============================================

/**
 * เพิ่มรายการรายรับ/รายจ่าย
 * @param {string} type - 'income' หรือ 'expense'
 * @param {number} amount - จำนวนเงิน
 * @param {string} category - หมวดหมู่
 * @param {string} description - รายละเอียด
 * @param {string} [date] - วันที่ (ถ้าไม่ระบุจะใช้วันนี้)
 * @returns {Promise<Object>} รายการที่เพิ่ม
 */
async function addTransaction(type, amount, category, description, date) {
  const txDate = date || getTodayBangkok();

  const docData = {
    type,
    amount,
    category,
    description,
    date: txDate,
    createdAt: Date.now(),
  };

  const docRef = await db.collection('transactions_xinyan').add(docData);

  return {
    id: docRef.id,
    type,
    amount,
    category,
    description,
    date: txDate,
  };
}

/**
 * ลบรายการล่าสุด
 * @returns {Promise<Object|null>} รายการที่ถูกลบ หรือ null ถ้าไม่มี
 */
async function deleteLastTransaction() {
  // ดึงรายการล่าสุดก่อน
  const snapshot = await db.collection('transactions_xinyan')
    .orderBy('createdAt', 'desc')
    .limit(1)
    .get();

  if (snapshot.empty) return null;

  const last = snapshot.docs[0];
  const data = last.data();
  data.id = last.id;

  // ลบรายการ
  await last.ref.delete();

  return data;
}

/**
 * ลบรายการตาม ID
 * @param {string} id - ID ของรายการ
 * @returns {Promise<boolean>} สำเร็จหรือไม่
 */
async function deleteTransaction(id) {
  const docRef = db.collection('transactions_xinyan').doc(id);
  const doc = await docRef.get();
  if (!doc.exists) return false;
  
  await docRef.delete();
  return true;
}

// =============================================
// Query: ดึงรายการ (Get transactions)
// =============================================

/**
 * ดึงรายการวันนี้
 * @returns {Promise<Array>} รายการทั้งหมดของวันนี้
 */
async function getToday() {
  const today = getTodayBangkok();
  const snapshot = await db.collection('transactions_xinyan')
    .where('date', '==', today)
    .get();
    
  const transactions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  transactions.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return transactions;
}

/**
 * ดึงรายการสัปดาห์นี้
 * @returns {Promise<Array>} รายการทั้งหมดของสัปดาห์นี้
 */
async function getWeek() {
  const weekStart = getWeekStartBangkok();
  const today = getTodayBangkok();
  
  const snapshot = await db.collection('transactions_xinyan')
    .where('date', '>=', weekStart)
    .where('date', '<=', today)
    .get();
    
  const transactions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  transactions.sort((a, b) => {
    if (a.date > b.date) return -1;
    if (a.date < b.date) return 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
  return transactions;
}

/**
 * ดึงรายการเดือนที่ระบุ
 * @param {number} year - ปี
 * @param {number} month - เดือน (1-12)
 * @returns {Promise<Array>} รายการทั้งหมดของเดือนที่ระบุ
 */
async function getMonth(year, month) {
  const ym = year && month
    ? { year, month }
    : getCurrentYearMonth();

  const monthStr = String(ym.month).padStart(2, '0');
  const prefix = `${ym.year}-${monthStr}`;
  const start = `${prefix}-01`;
  const end = `${prefix}-31`;

  const snapshot = await db.collection('transactions_xinyan')
    .where('date', '>=', start)
    .where('date', '<=', end)
    .get();
    
  const transactions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  
  transactions.sort((a, b) => {
    if (a.date > b.date) return -1;
    if (a.date < b.date) return 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
  return transactions;
}

/**
 * ดึงรายการพร้อม pagination และ filter
 * @param {Object} options - ตัวเลือก
 * @returns {Promise<{ data: Array, total: number, page: number, limit: number }>}
 */
async function getTransactions({ page = 1, limit = 20, type, category, startDate, endDate } = {}) {
  let query = db.collection('transactions_xinyan');
  
  if (type) query = query.where('type', '==', type);
  if (category) query = query.where('category', '==', category);
  if (startDate) query = query.where('date', '>=', startDate);
  if (endDate) query = query.where('date', '<=', endDate);
  
  const snapshot = await query.get();
  const transactions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  
  // Sort by date DESC, id (createdAt) DESC
  transactions.sort((a, b) => {
    if (a.date > b.date) return -1;
    if (a.date < b.date) return 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  const total = transactions.length;
  const offset = (page - 1) * limit;
  const data = transactions.slice(offset, offset + limit);

  return { data, total, page, limit };
}

// =============================================
// Summary: สรุปรายรับ-รายจ่าย
// =============================================

/**
 * สร้างสรุปจากรายการ
 * @param {Array} transactions - รายการทั้งหมด
 * @returns {Object} สรุป
 */
function buildSummary(transactions) {
  let totalIncome = 0;
  let totalExpense = 0;
  const byCategory = {};

  for (const tx of transactions) {
    if (tx.type === 'income') {
      totalIncome += tx.amount;
    } else {
      totalExpense += tx.amount;
    }

    // รวมตามหมวดหมู่
    if (!byCategory[tx.category]) {
      byCategory[tx.category] = { income: 0, expense: 0, count: 0 };
    }
    byCategory[tx.category][tx.type] += tx.amount;
    byCategory[tx.category].count++;
  }

  return {
    totalIncome,
    totalExpense,
    balance: totalIncome - totalExpense,
    transactionCount: transactions.length,
    byCategory,
    transactions,
  };
}

/**
 * สรุปรายรับ-รายจ่ายวันนี้
 * @returns {Promise<Object>} สรุปวันนี้
 */
async function getSummaryToday() {
  const transactions = await getToday();
  return { ...buildSummary(transactions), date: getTodayBangkok() };
}

/**
 * สรุปรายรับ-รายจ่ายสัปดาห์นี้
 * @returns {Promise<Object>} สรุปสัปดาห์
 */
async function getSummaryWeek() {
  const transactions = await getWeek();
  return {
    ...buildSummary(transactions),
    weekStart: getWeekStartBangkok(),
    weekEnd: getTodayBangkok(),
  };
}

/**
 * สรุปรายรับ-รายจ่ายเดือนที่ระบุ
 * @param {number} [year] - ปี
 * @param {number} [month] - เดือน
 * @returns {Promise<Object>} สรุปเดือน
 */
async function getSummaryMonth(year, month) {
  const ym = year && month
    ? { year, month }
    : getCurrentYearMonth();

  const transactions = await getMonth(ym.year, ym.month);
  return {
    ...buildSummary(transactions),
    year: ym.year,
    month: ym.month,
  };
}

// =============================================
// Trend & Analytics
// =============================================

/**
 * ดึงแนวโน้มรายเดือนย้อนหลัง N เดือน
 * @param {number} [months=6] - จำนวนเดือนย้อนหลัง
 * @returns {Promise<Array>} แนวโน้มรายเดือน
 */
async function getMonthlyTrend(months = 6) {
  const results = [];

  for (let i = 0; i < months; i++) {
    const now = new Date();
    // คำนวณเดือนย้อนหลัง
    now.setMonth(now.getMonth() - i);
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const monthStr = String(month).padStart(2, '0');
    
    const transactions = await getMonth(year, month);
    
    let income = 0;
    let expense = 0;
    for (const tx of transactions) {
      if (tx.type === 'income') income += tx.amount;
      if (tx.type === 'expense') expense += tx.amount;
    }

    results.push({
      year,
      month,
      label: `${monthStr}/${year}`,
      income,
      expense,
      balance: income - expense,
    });
  }

  // เรียงจากเก่าไปใหม่
  return results.reverse();
}

/**
 * แยกรายจ่ายตามหมวดหมู่ของเดือนที่ระบุ
 * @param {number} [year] - ปี
 * @param {number} [month] - เดือน
 * @returns {Promise<Array>} ข้อมูลแยกตามหมวดหมู่
 */
async function getCategoryBreakdown(year, month) {
  const ym = year && month
    ? { year, month }
    : getCurrentYearMonth();

  const transactions = await getMonth(ym.year, ym.month);
  
  const breakdownMap = {};
  for (const tx of transactions) {
    const key = `${tx.category}_${tx.type}`;
    if (!breakdownMap[key]) {
      breakdownMap[key] = {
        category: tx.category,
        type: tx.type,
        total: 0,
        count: 0
      };
    }
    breakdownMap[key].total += tx.amount;
    breakdownMap[key].count++;
  }
  
  return Object.values(breakdownMap).sort((a, b) => b.total - a.total);
}

// =============================================
// Budget: งบประมาณ
// =============================================

/**
 * ตั้งงบประมาณสำหรับหมวดหมู่
 * @param {string} category - หมวดหมู่
 * @param {number} amount - จำนวนเงิน
 * @param {string} [month] - เดือน (YYYY-MM) ถ้าไม่ระบุจะใช้เดือนปัจจุบัน
 * @returns {Promise<Object>} งบประมาณที่ตั้ง
 */
async function setBudget(category, amount, month) {
  const ym = getCurrentYearMonth();
  const budgetMonth = month || `${ym.year}-${String(ym.month).padStart(2, '0')}`;
  
  const docId = `${category}_${budgetMonth}`;

  await db.collection('budgets_xinyan').doc(docId).set({
    category,
    amount,
    month: budgetMonth
  });

  return { category, amount, month: budgetMonth };
}

/**
 * ดึงงบประมาณของเดือนที่ระบุ พร้อมข้อมูลการใช้จ่ายจริง
 * @param {string} [month] - เดือน (YYYY-MM)
 * @returns {Promise<Array>} งบประมาณพร้อมยอดใช้จ่ายจริง
 */
async function getBudget(month) {
  const ym = getCurrentYearMonth();
  const budgetMonth = month || `${ym.year}-${String(ym.month).padStart(2, '0')}`;
  
  const snapshot = await db.collection('budgets_xinyan')
    .where('month', '==', budgetMonth)
    .get();

  const budgets = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  budgets.sort((a, b) => a.category.localeCompare(b.category));
  
  const parts = budgetMonth.split('-');
  const transactions = await getMonth(parseInt(parts[0]), parseInt(parts[1]));

  return budgets.map(budget => {
    let spent = 0;
    for (const tx of transactions) {
      if (tx.type === 'expense' && tx.category === budget.category) {
        spent += tx.amount;
      }
    }
    
    return {
      ...budget,
      spent,
      remaining: budget.amount - spent,
      percentage: budget.amount > 0 ? Math.round((spent / budget.amount) * 100) : 0,
    };
  });
}

// =============================================
// Categories
// =============================================

/**
 * ดึงหมวดหมู่ทั้งหมด
 * @returns {Promise<Array>} หมวดหมู่ทั้งหมด
 */
async function getCategories() {
  const snapshot = await db.collection('categories_xinyan').get();
  const categories = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  
  categories.sort((a, b) => {
    if (a.type !== b.type) return a.type.localeCompare(b.type);
    if (a.id && b.id) return a.id.localeCompare(b.id);
    return 0;
  });
  return categories;
}

module.exports = {
  addTransaction,
  deleteLastTransaction,
  deleteTransaction,
  getToday,
  getWeek,
  getMonth,
  getTransactions,
  getSummaryToday,
  getSummaryWeek,
  getSummaryMonth,
  getMonthlyTrend,
  getCategoryBreakdown,
  setBudget,
  getBudget,
  getCategories,
};
