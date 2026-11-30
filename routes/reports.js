const express = require('express');
const router  = express.Router();
const db      = require('../config/db');
const auth    = require('../middleware/auth');
const PDFDocument = require('pdfkit');
const {
  drawPdfLogo,
  stampPdfFootersOnAllPages,
  getPdfContentBottom,
  ensureSpace,
  measureRowHeight,
  buildPdfColumns,
  drawReportHeader,
  drawFilterBox,
} = require('../utils/pdfHelpers');
const { formatDatePKT, formatDateTimePKT } = require('../utils/dateUtils');
const {
  checkDateRange,
  parseRange: parseProfitLossRange,
  buildProfitLoss,
  profitLossInvoices,
  profitLossExpenses,
  profitLossSegments,
  fmt: fmtPL,
} = require('../utils/profitLoss');

// â”€â”€â”€ Shared PDF constants â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
//
// All three reports (Ledger, Sales, Recovery) use identical table typography
// so rows look consistent across the system.
//
const TABLE_FONT_SIZE     = 8.5;   // data rows
const TABLE_HDR_FONT_SIZE = 8.5;   // column headers  (same weight, Bold applied separately)
const TABLE_HDR_H         = 20;    // fixed header-row height
const TABLE_MIN_ROW       = 18;    // minimum data-row height
const TABLE_TOP_PAD       = 4;     // top padding inside every row (y + TOP_PAD when drawing)

// â”€â”€â”€ Supplier Ledger â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

router.get('/supplier-ledger', auth, async (req, res) => {
  try {
    const { supplier_id, from_date, to_date } = req.query;
    if (!supplier_id) return res.status(400).json({ message: 'Supplier ID required' });
    checkDateRange(req.query);

    const [supplier] = await db.query('SELECT * FROM suppliers WHERE id=?', [supplier_id]);
    if (supplier.length === 0) return res.status(404).json({ message: 'Supplier not found' });

    let sql = 'SELECT * FROM supplier_ledger WHERE supplier_id=?';
    const params = [supplier_id];
    if (from_date) { sql += ' AND date >= ?'; params.push(from_date); }
    if (to_date)   { sql += ' AND date <= ?'; params.push(to_date);   }
    sql += ' ORDER BY date ASC, id ASC';
    const [ledger] = await db.query(sql, params);

    let openingBalance = 0;
    if (from_date) {
      const [ob] = await db.query(
        'SELECT COALESCE(SUM(dr)-SUM(cr),0) as ob FROM supplier_ledger WHERE supplier_id=? AND date < ?',
        [supplier_id, from_date]
      );
      openingBalance = parseFloat(ob[0].ob) || 0;
    }

    res.json({ supplier: supplier[0], ledger, openingBalance });
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

// â”€â”€â”€ Customer Ledger â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

router.get('/customer-ledger', auth, async (req, res) => {
  try {
    const { customer_id, from_date, to_date } = req.query;
    if (!customer_id) return res.status(400).json({ message: 'Customer ID required' });
    checkDateRange(req.query);

    const [customer] = await db.query(`
      SELECT cu.*, ci.name as city_name, a.name as area_name, t.name as territory_name
      FROM customers cu
      LEFT JOIN cities ci ON cu.city_id = ci.id
      LEFT JOIN areas  a  ON cu.area_id  = a.id
      LEFT JOIN territories t ON cu.territory_id = t.id
      WHERE cu.id = ?`, [customer_id]);
    if (customer.length === 0) return res.status(404).json({ message: 'Customer not found' });

    let sql = 'SELECT * FROM customer_ledger WHERE customer_id=?';
    const params = [customer_id];
    if (from_date) { sql += ' AND date >= ?'; params.push(from_date); }
    if (to_date)   { sql += ' AND date <= ?'; params.push(to_date);   }
    sql += ' ORDER BY date ASC, id ASC';
    const [ledger] = await db.query(sql, params);

    let openingBalance = 0;
    if (from_date) {
      const [ob] = await db.query(
        'SELECT COALESCE(SUM(dr)-SUM(cr),0) as ob FROM customer_ledger WHERE customer_id=? AND date < ?',
        [customer_id, from_date]
      );
      openingBalance = parseFloat(ob[0].ob) || 0;
    }

    res.json({ customer: customer[0], ledger, openingBalance });
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

// â”€â”€â”€ PDF: Supplier Ledger â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

router.get('/supplier-ledger/pdf', auth, async (req, res) => {
  try {
    const { supplier_id, from_date, to_date } = req.query;
    if (!supplier_id) return res.status(400).json({ message: 'Supplier ID required' });
    checkDateRange(req.query);
    const [supplier] = await db.query('SELECT * FROM suppliers WHERE id=?', [supplier_id]);
    if (supplier.length === 0) return res.status(404).json({ message: 'Not found' });

    let sql = 'SELECT * FROM supplier_ledger WHERE supplier_id=?';
    const params = [supplier_id];
    if (from_date) { sql += ' AND date >= ?'; params.push(from_date); }
    if (to_date)   { sql += ' AND date <= ?'; params.push(to_date);   }
    sql += ' ORDER BY date ASC, id ASC';
    const [ledger] = await db.query(sql, params);

    let openingBalance = 0;
    if (from_date) {
      const [ob] = await db.query(
        'SELECT COALESCE(SUM(dr)-SUM(cr),0) as ob FROM supplier_ledger WHERE supplier_id=? AND date < ?',
        [supplier_id, from_date]
      );
      openingBalance = parseFloat(ob[0].ob) || 0;
    }

    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="supplier-ledger-${supplier_id}.pdf"`);
    generateLedgerPDF(res, { type: 'Supplier', entity: supplier[0], ledger, openingBalance, from_date, to_date, company });
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

// â”€â”€â”€ PDF: Customer Ledger â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

router.get('/customer-ledger/pdf', auth, async (req, res) => {
  try {
    const { customer_id, from_date, to_date } = req.query;
    if (!customer_id) return res.status(400).json({ message: 'Customer ID required' });
    checkDateRange(req.query);
    const [customer] = await db.query(`
      SELECT cu.*, ci.name as city_name FROM customers cu
      LEFT JOIN cities ci ON cu.city_id = ci.id WHERE cu.id = ?`, [customer_id]);
    if (customer.length === 0) return res.status(404).json({ message: 'Not found' });

    let sql = 'SELECT * FROM customer_ledger WHERE customer_id=?';
    const params = [customer_id];
    if (from_date) { sql += ' AND date >= ?'; params.push(from_date); }
    if (to_date)   { sql += ' AND date <= ?'; params.push(to_date);   }
    sql += ' ORDER BY date ASC, id ASC';
    const [ledger] = await db.query(sql, params);

    let openingBalance = 0;
    if (from_date) {
      const [ob] = await db.query(
        'SELECT COALESCE(SUM(dr)-SUM(cr),0) as ob FROM customer_ledger WHERE customer_id=? AND date < ?',
        [customer_id, from_date]
      );
      openingBalance = parseFloat(ob[0].ob) || 0;
    }

    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="customer-ledger-${customer_id}.pdf"`);
    generateLedgerPDF(res, { type: 'Customer', entity: customer[0], ledger, openingBalance, from_date, to_date, company });
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

// â”€â”€â”€ generateLedgerPDF â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function generateLedgerPDF(res, { type, entity, ledger, openingBalance, from_date, to_date, company }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName    = company?.name    || 'Medivance';
  const companyAddress = company?.address || '';
  const companyContact = [company?.phone, company?.email].filter(Boolean).join('   |   ');

  const pageWidth    = doc.page.width;
  const left = 40, right = pageWidth - 40, contentWidth = right - left;

  // â”€â”€ Page header â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.fillColor('#000');
  const logoOffset      = drawPdfLogo(doc, left, 38, 42);
  const headerTextX     = left + logoOffset;
  const headerTextWidth = contentWidth * 0.62 - logoOffset;

  doc.font('Helvetica-Bold').fontSize(18).text(companyName, headerTextX, 40, { width: headerTextWidth });
  let headerY = doc.y + 2;
  if (companyAddress) {
    doc.font('Helvetica').fontSize(8.5).text(companyAddress, headerTextX, headerY, { width: headerTextWidth });
    headerY = doc.y + 1;
  }
  if (companyContact) {
    doc.font('Helvetica').fontSize(8.5).text(companyContact, headerTextX, headerY, { width: headerTextWidth });
    headerY = doc.y;
  }

  doc.font('Helvetica-Bold').fontSize(15).text('LEDGER STATEMENT', left, 40, { width: contentWidth, align: 'right', lineBreak: false });
  doc.font('Helvetica').fontSize(9).text(`${type} Account`, left, doc.y + 2, { width: contentWidth, align: 'right', lineBreak: false });
  doc.font('Helvetica').fontSize(8).text(`Generated: ${formatDatePKT(new Date())}`, left, doc.y + 2, { width: contentWidth, align: 'right', lineBreak: false });
  doc.fillColor('#000');

  let y = Math.max(headerY, doc.y) + 14;

  // â”€â”€ Entity details box â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const boxTop = y;
  doc.font('Helvetica-Bold').fontSize(10).text(entity.name, left + 10, y + 8);
  let ey = doc.y + 4;
  if (entity.address) {
    doc.font('Helvetica').fontSize(8.5).text(entity.address, left + 10, ey, { width: contentWidth * 0.6 });
    ey = doc.y + 2;
  }
  const metaParts = [];
  if (entity.phone)      metaParts.push(`Phone: ${entity.phone}`);
  if (entity.license_no) metaParts.push(`License No: ${entity.license_no}`);
  if (entity.city_name)  metaParts.push(`City: ${entity.city_name}`);
  if (metaParts.length) {
    doc.font('Helvetica').fontSize(8.5).text(metaParts.join('    '), left + 10, ey, { width: contentWidth * 0.85 });
    ey = doc.y;
  }
  const boxHeight = Math.max(50, ey - boxTop + 8);
  doc.rect(left, boxTop, contentWidth, boxHeight).stroke('#000');
  y = boxTop + boxHeight + 10;

  if (from_date || to_date) {
    doc.font('Helvetica').fontSize(8.5)
      .text(`Statement Period: ${from_date || 'Beginning'}  to  ${to_date || 'Present'}`, left, y);
    y = doc.y + 8;
  }

  // â”€â”€ Column layout â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const descW = contentWidth - 65 - 90 - 70 - 60 - 70;
  const cols = {
    date:    { x: left,                       w: 65  },
    invoice: { x: left + 65,                  w: 90  },
    desc:    { x: left + 155,                 w: descW },
    dr:      { x: left + 155 + descW,         w: 70  },
    cr:      { x: left + 155 + descW + 70,    w: 60  },
    balance: { x: left + 155 + descW + 130,   w: 70  },
  };

  const pageBottom = getPdfContentBottom(doc);

  function drawTableHeader(yy) {
    doc.moveTo(left, yy).lineTo(right, yy).lineWidth(1).strokeColor('#000').stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    doc.text('Date',        cols.date.x,    yy + TABLE_TOP_PAD, { width: cols.date.w });
    doc.text('Invoice No',  cols.invoice.x, yy + TABLE_TOP_PAD, { width: cols.invoice.w });
    doc.text('Description', cols.desc.x,    yy + TABLE_TOP_PAD, { width: cols.desc.w });
    doc.text('Debit',       cols.dr.x,      yy + TABLE_TOP_PAD, { width: cols.dr.w - 4,      align: 'right' });
    doc.text('Credit',      cols.cr.x,      yy + TABLE_TOP_PAD, { width: cols.cr.w - 4,      align: 'right' });
    doc.text('Balance',     cols.balance.x, yy + TABLE_TOP_PAD, { width: cols.balance.w - 4, align: 'right' });
    doc.moveTo(left, yy + TABLE_HDR_H).lineTo(right, yy + TABLE_HDR_H).lineWidth(1).strokeColor('#000').stroke();
    return yy + TABLE_HDR_H;
  }

  let runningBalance = openingBalance;
  y = drawTableHeader(y);

  // â”€â”€ Opening balance row â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  {
    const balStr = `${Math.abs(runningBalance).toFixed(2)} ${runningBalance >= 0 ? 'Dr' : 'Cr'}`;
    doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    doc.text('-',               cols.date.x,    y + TABLE_TOP_PAD, { width: cols.date.w,        lineBreak: false });
    doc.text('-',               cols.invoice.x, y + TABLE_TOP_PAD, { width: cols.invoice.w,     lineBreak: false });
    doc.text('Opening Balance', cols.desc.x,    y + TABLE_TOP_PAD, { width: cols.desc.w,        lineBreak: false });
    doc.text('-',               cols.dr.x,      y + TABLE_TOP_PAD, { width: cols.dr.w - 4,      align: 'right', lineBreak: false });
    doc.text('-',               cols.cr.x,      y + TABLE_TOP_PAD, { width: cols.cr.w - 4,      align: 'right', lineBreak: false });
    doc.text(balStr,            cols.balance.x, y + TABLE_TOP_PAD, { width: cols.balance.w - 4, align: 'right', lineBreak: false });
    y += TABLE_MIN_ROW;
  }

  let totalDr = 0, totalCr = 0;

  for (const row of ledger) {
    const dr = parseFloat(row.dr) || 0;
    const cr = parseFloat(row.cr) || 0;
    runningBalance += dr - cr;
    totalDr += dr;
    totalCr += cr;

    const dateStr    = formatDatePKT(row.date);
    const invoiceStr = row.invoice_no  || '-';
    const descStr    = row.description || '-';
    const drStr      = dr > 0 ? dr.toFixed(2) : '-';
    const crStr      = cr > 0 ? cr.toFixed(2) : '-';
    const balStr     = `${Math.abs(runningBalance).toFixed(2)} ${runningBalance >= 0 ? 'Dr' : 'Cr'}`;

    // Set font before measuring so heightOfString uses the exact same metrics
    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    const rowH = measureRowHeight(doc, [
      { text: dateStr,    width: cols.date.w        },
      { text: invoiceStr, width: cols.invoice.w      },
      { text: descStr,    width: cols.desc.w         },
      { text: drStr,      width: cols.dr.w - 4       },
      { text: crStr,      width: cols.cr.w - 4       },
      { text: balStr,     width: cols.balance.w - 4  },
    ], TABLE_MIN_ROW);

    if (y + rowH > pageBottom) {
      doc.addPage();
      y = doc.page.margins.top;
      y = drawTableHeader(y);
    }

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    doc.text(dateStr,    cols.date.x,    y + TABLE_TOP_PAD, { width: cols.date.w,        lineBreak: false });
    doc.text(invoiceStr, cols.invoice.x, y + TABLE_TOP_PAD, { width: cols.invoice.w,     lineBreak: false });
    doc.text(descStr,    cols.desc.x,    y + TABLE_TOP_PAD, { width: cols.desc.w         }); // wraps freely
    doc.text(drStr,      cols.dr.x,      y + TABLE_TOP_PAD, { width: cols.dr.w - 4,      align: 'right', lineBreak: false });
    doc.text(crStr,      cols.cr.x,      y + TABLE_TOP_PAD, { width: cols.cr.w - 4,      align: 'right', lineBreak: false });
    doc.text(balStr,     cols.balance.x, y + TABLE_TOP_PAD, { width: cols.balance.w - 4, align: 'right', lineBreak: false });

    y += rowH;
  }

  // Rule after last row
  doc.moveTo(left, y).lineTo(right, y).lineWidth(1).strokeColor('#000').stroke();
  y += 8;

  // â”€â”€ Totals & closing balance â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  y = ensureSpace(doc, y, 70);
  const closingBalStr = `${Math.abs(runningBalance).toFixed(2)} ${runningBalance >= 0 ? 'Dr' : 'Cr'}`;

  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE).fillColor('#000');
  doc.text('Total',                cols.desc.x,    y, { width: cols.desc.w,         lineBreak: false });
  doc.text(totalDr.toFixed(2),     cols.dr.x,      y, { width: cols.dr.w - 4,      align: 'right', lineBreak: false });
  doc.text(totalCr.toFixed(2),     cols.cr.x,      y, { width: cols.cr.w - 4,      align: 'right', lineBreak: false });
  doc.text(closingBalStr,          cols.balance.x, y, { width: cols.balance.w - 4, align: 'right', lineBreak: false });

  y += 18;
  doc.font('Helvetica-Bold').fontSize(10)
    .text(
      // Both ledgers are kept as amount outstanding (Dr = owed): a customer's
      // Dr balance is receivable, a supplier's Dr balance is payable.
      `Closing Balance: PKR ${Math.abs(runningBalance).toFixed(2)} ${
        runningBalance >= 0
          ? (type === 'Supplier' ? 'Payable (Dr)' : 'Receivable (Dr)')
          : (type === 'Supplier' ? 'Advance to supplier (Cr)' : 'Advance from customer (Cr)')}`,
      left, y, { width: contentWidth, align: 'right', lineBreak: false }
    );

  stampPdfFootersOnAllPages(doc, { left, right, contentWidth, companyName });
  doc.flushPages();
  doc.end();
}

// â”€â”€â”€ Sales report data â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function fetchSalesReportData({ from_date, to_date, salesman_id }) {
  // One row per invoice (by invoice date). Sources — the same ones the Sale
  // Summary and Profit & Loss use, so the three reports agree:
  //   gross     = sales.total_amount (always = SUM(sale_items.total); an
  //               invoice's total is never reduced by a return)
  //   discount  = recovery-time discounts, SUM(recoveries.total_discount)
  //   return    = SUM(return_items.return_amount) — the returned units
  //               themselves, not the recovery header's total_return_amount
  //               (a few legacy recoveries carry returned items with a 0
  //               header; the Profit & Loss checks list those invoices)
  //   net       = gross − discount − return
  //   recovered = SUM(recoveries.net_collected)
  let sql = `
    SELECT s.id, s.date, s.invoice_no, c.name AS customer_name,
           e.name AS salesman_name,
           s.total_amount AS gross_amount,
           COALESCE(ri_agg.return_amount, 0) AS return_amount,
           COALESCE(r_agg.total_discount, 0) AS discount,
           (s.total_amount - COALESCE(ri_agg.return_amount, 0) - COALESCE(r_agg.total_discount, 0)) AS net_amount,
           COALESCE(r_agg.net_collected, 0) AS recovered_amount
    FROM sales s
    JOIN customers c ON s.customer_id = c.id
    LEFT JOIN employees e ON s.salesman_id = e.id
    LEFT JOIN (
      SELECT sale_id, SUM(total_discount) AS total_discount, SUM(net_collected) AS net_collected
      FROM recoveries GROUP BY sale_id
    ) r_agg ON r_agg.sale_id = s.id
    LEFT JOIN (
      SELECT sale_id, SUM(COALESCE(return_amount, 0)) AS return_amount
      FROM return_items GROUP BY sale_id
    ) ri_agg ON ri_agg.sale_id = s.id
    WHERE 1=1`;
  const params = [];
  if (from_date)   { sql += ' AND s.date >= ?'; params.push(from_date); }
  if (to_date)     { sql += ' AND s.date <= ?'; params.push(to_date);   }
  if (salesman_id) { sql += ' AND s.salesman_id = ?'; params.push(salesman_id); }
  sql += ' ORDER BY s.date ASC, s.id ASC';
  const [rows] = await db.query(sql, params);
  return rows;
}

// â”€â”€â”€ Recovery report data â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// Delivery By filter shared by both Recovery Report views: `delivery_ids`
// (csv of employee ids), or the single `supplier_id` sent by clients deployed
// before 2026-12. The person is always the INVOICE's Delivery By
// (sales.delivery_by, the only place it is stored; owner decision 2026-12-01).
function recoveryDeliveryIds(query) {
  const ids = parseCsvIds(query.delivery_ids);
  if (!ids.length && query.supplier_id) ids.push(...parseCsvIds(String(query.supplier_id)));
  return ids.map(Number);
}

// "Sanwal", "Sanwal, Office", or "Ali, Office, Sanwal and 2 more" for the PDF
// filter box (one line, so long lists are shortened).
async function deliveryByLabel(ids) {
  if (!ids.length) return 'All';
  const [rows] = await db.query(
    `SELECT name FROM employees WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY name ASC`, ids);
  const names = rows.map(r => r.name).filter(Boolean);
  if (!names.length) return 'Selected';
  return names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
}

async function fetchRecoveryReportData({ from_date, to_date, delivery_ids = [] }) {
  // One row per recovery entry (by recovery date). "Gross" is what the
  // invoice still owed just before this entry: its total less the discount,
  // returns and cash of every EARLIER recovery of the same invoice (date,
  // then id) — including recoveries before the From date. (It used to start
  // from the full invoice total at the first row inside the range, so a
  // range that skipped earlier recoveries overstated what was pending.)
  // Net pending = gross − this entry's discount, returns and cash.
  let sql = `
    SELECT
      r.id,
      r.date,
      r.sale_id,
      c.name AS customer_name,
      s.invoice_no,
      s.delivery_by,
      d.name AS delivery_by_name,
      COALESCE(r.total_return_amount, 0) AS total_return_amount,
      COALESCE(r.total_discount, 0) AS total_discount,
      COALESCE(r.net_collected, 0) AS net_collected,
      s.total_amount - COALESCE((
        SELECT SUM(COALESCE(p.total_discount, 0) + COALESCE(p.total_return_amount, 0) + COALESCE(p.net_collected, 0))
          FROM recoveries p
         WHERE p.sale_id = r.sale_id
           AND (p.date < r.date OR (p.date = r.date AND p.id < r.id))
      ), 0) AS pending_before
    FROM recoveries r
    JOIN sales s ON r.sale_id = s.id
    JOIN customers c ON s.customer_id = c.id
    LEFT JOIN employees d ON d.id = s.delivery_by
    WHERE 1=1
  `;

  const params = [];

  if (from_date) {
    sql += ' AND r.date >= ?';
    params.push(from_date);
  }

  if (to_date) {
    sql += ' AND r.date <= ?';
    params.push(to_date);
  }

  if (delivery_ids.length) {
    sql += ` AND s.delivery_by IN (${delivery_ids.map(() => '?').join(',')})`;
    params.push(...delivery_ids);
  }

  sql += ' ORDER BY r.date ASC, r.id ASC';

  const [rows] = await db.query(sql, params);
  const money2 = (n) => Math.round(parseFloat(n || 0) * 100) / 100;

  return rows.map(r => {
    const gross = money2(r.pending_before);
    const discount = money2(r.total_discount);
    const ret = money2(r.total_return_amount);
    const recov = money2(r.net_collected);
    return {
      id: r.id,
      date: r.date,
      sale_id: String(r.sale_id || ''),
      invoice_no: r.invoice_no,
      customer_name: r.customer_name,
      delivery_by: r.delivery_by ?? null,
      delivery_by_name: r.delivery_by_name ?? null,
      gross_amount: gross,
      discount,
      return_amount: ret,
      recovered_amount: recov,
      net_pending: money2(gross - discount - ret - recov),
    };
  });
}

// --- Recovery Summary data (one row per Delivery By) -----------------------
//
// The Detailed view's entries, rolled up by the invoice's Delivery By. Every
// entry of an invoice belongs to the same person, so per invoice:
//   gross_sale  = what it owed before its FIRST entry in the period
//                 (the invoice total if nothing was recorded on it earlier)
//   balance_due = what it owed after its LAST entry in the period
// and return / discount / recovered add up entry by entry. Each row then
// reconciles exactly: net_sale = gross_sale - return_amount and
// balance_due = net_sale - discount - recovered_amount, and the totals equal
// the Detailed view's "Pending before" / "Still pending" for the same filters.
// All sums are in paisa. Invoices without a Delivery By form one row with
// delivery_by null ("Not assigned"), listed last; the rest by name.
async function fetchRecoverySummaryData(params) {
  const entries = await fetchRecoveryReportData(params);
  const paisa = (v) => Math.round((parseFloat(v) || 0) * 100);
  const groups = new Map();
  for (const e of entries) {
    const key = e.delivery_by === null ? 'none' : String(e.delivery_by);
    let g = groups.get(key);
    if (!g) {
      g = { delivery_by: e.delivery_by, delivery_by_name: e.delivery_by_name,
            invoices: new Map(), entries: 0, ret: 0, disc: 0, rec: 0 };
      groups.set(key, g);
    }
    g.entries += 1;
    g.ret += paisa(e.return_amount);
    g.disc += paisa(e.discount);
    g.rec += paisa(e.recovered_amount);
    const inv = g.invoices.get(e.sale_id) || { first: paisa(e.gross_amount) };
    inv.last = paisa(e.net_pending);
    g.invoices.set(e.sale_id, inv);
  }

  const rupees = (p) => p / 100;
  const totals = { invoices: 0, entries: 0, gross: 0, ret: 0, disc: 0, rec: 0, bal: 0 };
  const rows = [...groups.values()].map(g => {
    let gross = 0, bal = 0;
    for (const inv of g.invoices.values()) { gross += inv.first; bal += inv.last; }
    totals.invoices += g.invoices.size; totals.entries += g.entries;
    totals.gross += gross; totals.ret += g.ret; totals.disc += g.disc; totals.rec += g.rec; totals.bal += bal;
    return {
      delivery_by: g.delivery_by,
      delivery_by_name: g.delivery_by === null ? null : (g.delivery_by_name || `Employee #${g.delivery_by}`),
      invoices: g.invoices.size,
      entries: g.entries,
      gross_sale: rupees(gross),
      return_amount: rupees(g.ret),
      net_sale: rupees(gross - g.ret),
      discount: rupees(g.disc),
      recovered_amount: rupees(g.rec),
      balance_due: rupees(bal),
    };
  });
  rows.sort((a, b) => {
    if ((a.delivery_by === null) !== (b.delivery_by === null)) return a.delivery_by === null ? 1 : -1;
    return String(a.delivery_by_name || '').localeCompare(String(b.delivery_by_name || ''));
  });
  return {
    rows,
    totals: {
      invoices: totals.invoices,
      entries: totals.entries,
      gross_sale: rupees(totals.gross),
      return_amount: rupees(totals.ret),
      net_sale: rupees(totals.gross - totals.ret),
      discount: rupees(totals.disc),
      recovered_amount: rupees(totals.rec),
      balance_due: rupees(totals.bal),
    },
  };
}


// â”€â”€â”€ JSON endpoints â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

router.get('/sales-report', auth, async (req, res) => {
  try {
    const { from_date, to_date, salesman_id } = req.query;
    checkDateRange(req.query);
    const rows = await fetchSalesReportData({ from_date, to_date, salesman_id: salesman_id || null });
    res.json({ rows });
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

router.get('/recovery-report', auth, async (req, res) => {
  try {
    const { from_date, to_date } = req.query;
    checkDateRange(req.query);
    const rows = await fetchRecoveryReportData({
      from_date, to_date, delivery_ids: recoveryDeliveryIds(req.query),
    });
    res.json({ rows });
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

router.get('/recovery-report/summary', auth, async (req, res) => {
  try {
    const { from_date, to_date } = req.query;
    checkDateRange(req.query);
    const data = await fetchRecoverySummaryData({
      from_date, to_date, delivery_ids: recoveryDeliveryIds(req.query),
    });
    res.json(data);
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

// â”€â”€â”€ PDF endpoints â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

router.get('/sales-report/pdf', auth, async (req, res) => {
  try {
    const { from_date, to_date, salesman_id } = req.query;
    checkDateRange(req.query);
    const rows = await fetchSalesReportData({ from_date, to_date, salesman_id: salesman_id || null });
    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');

    let salesmanLabel = 'All';
    if (salesman_id) {
      const [emp] = await db.query('SELECT name FROM employees WHERE id=?', [salesman_id]);
      salesmanLabel = emp[0]?.name || salesman_id;
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="sales-report.pdf"');
    generateSalesReportPDF(res, { rows, from_date, to_date, salesmanLabel, company });
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

router.get('/recovery-report/pdf', auth, async (req, res) => {
  try {
    const { from_date, to_date } = req.query;
    checkDateRange(req.query);
    const deliveryIds = recoveryDeliveryIds(req.query);
    const rows = await fetchRecoveryReportData({ from_date, to_date, delivery_ids: deliveryIds });
    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');
    const deliveryLabel = await deliveryByLabel(deliveryIds);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="recovery-report.pdf"');
    generateRecoveryReportPDF(res, { rows, from_date, to_date, deliveryLabel, company });
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

router.get('/recovery-report/summary/pdf', auth, async (req, res) => {
  try {
    const { from_date, to_date } = req.query;
    checkDateRange(req.query);
    const deliveryIds = recoveryDeliveryIds(req.query);
    const data = await fetchRecoverySummaryData({ from_date, to_date, delivery_ids: deliveryIds });
    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');
    const deliveryLabel = await deliveryByLabel(deliveryIds);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="recovery-summary.pdf"');
    generateRecoverySummaryPDF(res, { ...data, from_date, to_date, deliveryLabel, company });
  } catch (err) { res.status(err.status || 500).json({ message: err.message }); }
});

// â”€â”€â”€ generateSalesReportPDF â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function generateSalesReportPDF(res, { rows, from_date, to_date, salesmanLabel, company }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName  = company?.name || 'Medivance';
  const left = 40, right = doc.page.width - 40, contentWidth = right - left;
  const footerOpts   = { left, right, contentWidth, companyName };

  let y = drawReportHeader(doc, {
    company, title: 'SALES REPORT', subtitle: 'Distribution Sales Summary', left, right, contentWidth,
  });

  y = drawFilterBox(doc, {
    left, contentWidth, y,
    filters: [
      `Period: ${from_date || 'Beginning'}  to  ${to_date || 'Present'}`,
      `Salesman: ${salesmanLabel}`,
    ],
  });

  const cols = buildPdfColumns(left, contentWidth, [
    { label: 'Sr',        w: 18 },
    { label: 'Date',      w: 54 },
    { label: 'Invoice',   w: 52 },
    { label: 'Customer',  w: 'flex' },
    { label: 'Gross',     w: 62, align: 'right' },
    { label: 'Disc.',     w: 58, align: 'right' },
    { label: 'Return',    w: 52, align: 'right' },
    { label: 'Net',       w: 62, align: 'right' },
    { label: 'Recovered', w: 62, align: 'right' },
  ]);

  const pageBottom = getPdfContentBottom(doc);

  function drawHdr(yy) {
    doc.moveTo(left, yy).lineTo(right, yy).lineWidth(1).strokeColor('#000').stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    cols.forEach(c =>
      doc.text(c.label, c.x + 2, yy + TABLE_TOP_PAD, { width: c.w - 4, align: c.align, lineBreak: false })
    );
    doc.moveTo(left, yy + TABLE_HDR_H).lineTo(right, yy + TABLE_HDR_H).stroke();
    return yy + TABLE_HDR_H;
  }

  y = drawHdr(y);
  const totals = { gross: 0, ret: 0, disc: 0, net: 0, rec: 0 };

  rows.forEach((row, i) => {
    const gross = parseFloat(row.gross_amount)    || 0;
    const disc  = parseFloat(row.discount)        || 0;
    const ret   = parseFloat(row.return_amount)   || 0;
    const net   = parseFloat(row.net_amount)      || 0;
    const rec   = parseFloat(row.recovered_amount)|| 0;
    totals.gross += gross; totals.ret += ret; totals.disc += disc;
    totals.net   += net;   totals.rec += rec;

    const srStr      = String(i + 1);
    const dateStr    = formatDatePKT(row.date);
    const invoiceStr = row.invoice_no    || '-';
    const custStr    = row.customer_name || '-';
    const grossStr   = gross.toFixed(2);
    const discStr    = disc > 0 ? disc.toFixed(2) : '-';
    const retStr     = ret  > 0 ? ret.toFixed(2)  : '-';
    const netStr     = net.toFixed(2);
    const recStr     = rec  > 0 ? rec.toFixed(2)  : '-';

    // Must set font before measuring
    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    const rowH = measureRowHeight(doc, [
      { text: srStr,      width: cols[0].w - 4 },
      { text: dateStr,    width: cols[1].w - 4 },
      { text: invoiceStr, width: cols[2].w - 4 },
      { text: custStr,    width: cols[3].w - 4 },  // flex col â€“ most likely to wrap
      { text: grossStr,   width: cols[4].w - 4 },
      { text: retStr,     width: cols[5].w - 4 },
      { text: discStr,    width: cols[6].w - 4 },
      { text: netStr,     width: cols[7].w - 4 },
      { text: recStr,     width: cols[8].w - 4 },
    ], TABLE_MIN_ROW);

    if (y + rowH > pageBottom) { doc.addPage(); y = doc.page.margins.top; y = drawHdr(y); }

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    doc.text(srStr,      cols[0].x + 2, y + TABLE_TOP_PAD, { width: cols[0].w - 4, lineBreak: false });
    doc.text(dateStr,    cols[1].x + 2, y + TABLE_TOP_PAD, { width: cols[1].w - 4, lineBreak: false });
    doc.text(invoiceStr, cols[2].x + 2, y + TABLE_TOP_PAD, { width: cols[2].w - 4, lineBreak: false });
    doc.text(custStr,    cols[3].x + 2, y + TABLE_TOP_PAD, { width: cols[3].w - 4 }); // wraps freely
    doc.text(grossStr,   cols[4].x + 2, y + TABLE_TOP_PAD, { width: cols[4].w - 4, align: 'right', lineBreak: false });
    doc.text(discStr,    cols[5].x + 2, y + TABLE_TOP_PAD, { width: cols[5].w - 4, align: 'right', lineBreak: false });
    doc.text(retStr,     cols[6].x + 2, y + TABLE_TOP_PAD, { width: cols[6].w - 4, align: 'right', lineBreak: false });
    doc.text(netStr,     cols[7].x + 2, y + TABLE_TOP_PAD, { width: cols[7].w - 4, align: 'right', lineBreak: false });
    doc.text(recStr,     cols[8].x + 2, y + TABLE_TOP_PAD, { width: cols[8].w - 4, align: 'right', lineBreak: false });
    y += rowH;
  });

  doc.moveTo(left, y).lineTo(right, y).stroke();
  y += 8;
  y = ensureSpace(doc, y, 24);

  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE);
  doc.text('TOTAL',                  cols[3].x + 2, y, { width: cols[3].w - 4,  lineBreak: false });
  doc.text(totals.gross.toFixed(2),  cols[4].x + 2, y, { width: cols[4].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.disc.toFixed(2),   cols[5].x + 2, y, { width: cols[5].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.ret.toFixed(2),    cols[6].x + 2, y, { width: cols[6].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.net.toFixed(2),    cols[7].x + 2, y, { width: cols[7].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.rec.toFixed(2),    cols[8].x + 2, y, { width: cols[8].w - 4, align: 'right', lineBreak: false });

  stampPdfFootersOnAllPages(doc, footerOpts);
  doc.flushPages();
  doc.end();
}

// â”€â”€â”€ generateRecoveryReportPDF â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function generateRecoveryReportPDF(res, { rows, from_date, to_date, deliveryLabel, company }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName  = company?.name || 'Medivance';
  const left = 40, right = doc.page.width - 40, contentWidth = right - left;
  const footerOpts   = { left, right, contentWidth, companyName };

  let y = drawReportHeader(doc, {
    company, title: 'RECOVERY REPORT', subtitle: 'Detailed — one line per recovery entry', left, right, contentWidth,
  });

  y = drawFilterBox(doc, {
    left, contentWidth, y,
    filters: [
      `Period: ${from_date ? formatDatePKT(from_date) : 'Beginning'}  to  ${to_date ? formatDatePKT(to_date) : 'Present'}`,
      `Delivery By: ${deliveryLabel}`,
    ],
  });

  const cols = buildPdfColumns(left, contentWidth, [
    { label: 'Sr',             w: 21 },
    { label: 'Date',           w: 56 },
    { label: 'Invoice',        w: 60 },
    { label: 'Customer',       w: 'flex' },
    { label: 'Pending Before', w: 74, align: 'right' },
    { label: 'Disc.',          w: 50, align: 'right' },
    { label: 'Return',         w: 54, align: 'right' },
    { label: 'Recovered',      w: 60, align: 'right' },
    { label: 'Pending After',  w: 72, align: 'right' },
  ]);

  const pageBottom = getPdfContentBottom(doc);

  function drawHdr(yy) {
    doc.moveTo(left, yy).lineTo(right, yy).lineWidth(1).strokeColor('#000').stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    cols.forEach(c =>
      doc.text(c.label, c.x + 2, yy + TABLE_TOP_PAD, { width: c.w - 4, align: c.align, lineBreak: false })
    );
    doc.moveTo(left, yy + TABLE_HDR_H).lineTo(right, yy + TABLE_HDR_H).stroke();
    return yy + TABLE_HDR_H;
  }

  y = drawHdr(y);
  // Discount / return / recovered add up across rows. Pending does not: an
  // invoice recovered in several entries has several rows, so the totals
  // take its pending before its FIRST row and after its LAST row here.
  const totals = { gross: 0, rec: 0, disc: 0, ret: 0, pending: 0 };
  const firstRow = new Map(), lastRow = new Map();
  rows.forEach(r => {
    if (!firstRow.has(r.sale_id)) firstRow.set(r.sale_id, r);
    lastRow.set(r.sale_id, r);
  });
  const paisa = (v) => Math.round((parseFloat(v) || 0) * 100);
  totals.gross   = [...firstRow.values()].reduce((s2, r) => s2 + paisa(r.gross_amount), 0) / 100;
  totals.pending = [...lastRow.values()].reduce((s2, r) => s2 + paisa(r.net_pending), 0) / 100;

  rows.forEach((row, i) => {
    const gross   = parseFloat(row.gross_amount)    || 0;
    const disc    = parseFloat(row.discount)        || 0;
    const ret     = parseFloat(row.return_amount)   || 0;
    const rec     = parseFloat(row.recovered_amount)|| 0;
    const pending = parseFloat(row.net_pending)     || 0;
    totals.rec += rec; totals.ret += ret; totals.disc += disc;

    const srStr      = String(i + 1);
    const dateStr    = formatDatePKT(row.date);
    const invoiceStr = row.invoice_no || '-';
    const custStr    = row.customer_name || '-';
    const grossStr   = gross.toFixed(2);
    const discStr    = disc > 0 ? disc.toFixed(2) : '-';
    const retStr     = ret  > 0 ? ret.toFixed(2)  : '-';
    const recStr     = rec.toFixed(2);
    const pendingStr = pending.toFixed(2);

    // Must set font before measuring
    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    const rowH = measureRowHeight(doc, [
      { text: srStr,      width: cols[0].w - 4 },
      { text: dateStr,    width: cols[1].w - 4 },
      { text: invoiceStr, width: cols[2].w - 4 },
      { text: custStr,    width: cols[3].w - 4 },  // flex col â€“ most likely to wrap
      { text: grossStr,   width: cols[4].w - 4 },
      { text: discStr,    width: cols[5].w - 4 },
      { text: retStr,     width: cols[6].w - 4 },
      { text: recStr,     width: cols[7].w - 4 },
      { text: pendingStr, width: cols[8].w - 4 },
    ], TABLE_MIN_ROW);

    if (y + rowH > pageBottom) { doc.addPage(); y = doc.page.margins.top; y = drawHdr(y); }

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    doc.text(srStr,      cols[0].x + 2, y + TABLE_TOP_PAD, { width: cols[0].w - 4, lineBreak: false });
    doc.text(dateStr,    cols[1].x + 2, y + TABLE_TOP_PAD, { width: cols[1].w - 4, lineBreak: false });
    doc.text(invoiceStr, cols[2].x + 2, y + TABLE_TOP_PAD, { width: cols[2].w - 4, lineBreak: false });
    doc.text(custStr,    cols[3].x + 2, y + TABLE_TOP_PAD, { width: cols[3].w - 4 }); // wraps freely
    doc.text(grossStr,   cols[4].x + 2, y + TABLE_TOP_PAD, { width: cols[4].w - 4, align: 'right', lineBreak: false });
    doc.text(discStr,    cols[5].x + 2, y + TABLE_TOP_PAD, { width: cols[5].w - 4, align: 'right', lineBreak: false });
    doc.text(retStr,     cols[6].x + 2, y + TABLE_TOP_PAD, { width: cols[6].w - 4, align: 'right', lineBreak: false });
    doc.text(recStr,     cols[7].x + 2, y + TABLE_TOP_PAD, { width: cols[7].w - 4, align: 'right', lineBreak: false });
    doc.text(pendingStr, cols[8].x + 2, y + TABLE_TOP_PAD, { width: cols[8].w - 4, align: 'right', lineBreak: false });
    y += rowH;
  });

  doc.moveTo(left, y).lineTo(right, y).stroke();
  y += 8;
  y = ensureSpace(doc, y, 24);

  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE);
  doc.text('TOTAL (pending per invoice)', cols[3].x + 2, y, { width: cols[3].w - 4,  lineBreak: false });
  doc.text(totals.gross.toFixed(2),    cols[4].x + 2, y, { width: cols[4].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.disc.toFixed(2),     cols[5].x + 2, y, { width: cols[5].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.ret.toFixed(2),      cols[6].x + 2, y, { width: cols[6].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.rec.toFixed(2),      cols[7].x + 2, y, { width: cols[7].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.pending.toFixed(2),  cols[8].x + 2, y, { width: cols[8].w - 4, align: 'right', lineBreak: false });

  stampPdfFootersOnAllPages(doc, footerOpts);
  doc.flushPages();
  doc.end();
}

// --- generateRecoverySummaryPDF ----------------------------------------------

function generateRecoverySummaryPDF(res, { rows, totals, from_date, to_date, deliveryLabel, company }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName = company?.name || 'Medivance';
  const left = 40, right = doc.page.width - 40, contentWidth = right - left;
  const footerOpts = { left, right, contentWidth, companyName };

  let y = drawReportHeader(doc, {
    company, title: 'RECOVERY SUMMARY', subtitle: 'Totals by Delivery By', left, right, contentWidth,
  });

  y = drawFilterBox(doc, {
    left, contentWidth, y,
    filters: [
      `Period: ${from_date ? formatDatePKT(from_date) : 'Beginning'}  to  ${to_date ? formatDatePKT(to_date) : 'Present'}`,
      `Delivery By: ${deliveryLabel}`,
    ],
  });

  const cols = buildPdfColumns(left, contentWidth, [
    { label: 'Sr',          w: 20 },
    { label: 'Delivery By', w: 'flex' },
    { label: 'Invoices',    w: 42, align: 'right' },
    { label: 'Gross Sale',  w: 62, align: 'right' },
    { label: 'Return',      w: 54, align: 'right' },
    { label: 'Net Sale',    w: 62, align: 'right' },
    { label: 'Discount',    w: 52, align: 'right' },
    { label: 'Recovered',   w: 62, align: 'right' },
    { label: 'Balance Due', w: 64, align: 'right' },
  ]);
  const pageBottom = getPdfContentBottom(doc);
  // Negative amounts (a customer left in credit by returns) in brackets.
  const amt = (v) => { const n = parseFloat(v) || 0; return n < 0 ? `(${Math.abs(n).toFixed(2)})` : n.toFixed(2); };

  function drawHdr(yy) {
    doc.moveTo(left, yy).lineTo(right, yy).lineWidth(1).strokeColor('#000').stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    cols.forEach(c =>
      doc.text(c.label, c.x + 2, yy + TABLE_TOP_PAD, { width: c.w - 4, align: c.align, lineBreak: false })
    );
    doc.moveTo(left, yy + TABLE_HDR_H).lineTo(right, yy + TABLE_HDR_H).stroke();
    return yy + TABLE_HDR_H;
  }

  y = drawHdr(y);
  rows.forEach((row, i) => {
    const cells = [
      String(i + 1),
      row.delivery_by_name || 'Not assigned',
      String(row.invoices),
      amt(row.gross_sale),
      parseFloat(row.return_amount) > 0 ? amt(row.return_amount) : '-',
      amt(row.net_sale),
      parseFloat(row.discount) > 0 ? amt(row.discount) : '-',
      amt(row.recovered_amount),
      amt(row.balance_due),
    ];
    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    const rowH = measureRowHeight(doc, cells.map((t, k) => ({ text: t, width: cols[k].w - 4 })), TABLE_MIN_ROW);
    if (y + rowH > pageBottom) { doc.addPage(); y = doc.page.margins.top; y = drawHdr(y); }

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    cells.forEach((t, k) => {
      const wraps = k === 1; // the name may wrap; numbers never do
      doc.text(t, cols[k].x + 2, y + TABLE_TOP_PAD,
        wraps ? { width: cols[k].w - 4 } : { width: cols[k].w - 4, align: cols[k].align, lineBreak: false });
    });
    y += rowH;
  });

  doc.moveTo(left, y).lineTo(right, y).stroke();
  y += 8;
  y = ensureSpace(doc, y, 24);

  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE);
  const tot = [
    [1, 'TOTAL'], [2, String(totals.invoices)], [3, amt(totals.gross_sale)], [4, amt(totals.return_amount)],
    [5, amt(totals.net_sale)], [6, amt(totals.discount)], [7, amt(totals.recovered_amount)], [8, amt(totals.balance_due)],
  ];
  tot.forEach(([k, t]) => doc.text(t, cols[k].x + 2, y,
    { width: cols[k].w - 4, align: k === 1 ? 'left' : 'right', lineBreak: false }));

  stampPdfFootersOnAllPages(doc, footerOpts);
  doc.flushPages();
  doc.end();
}

// â”€â”€â”€ Sale Summary (multi-level / layered) report â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
//
// Lets the user pick up to 4 "layers" â€” an ordered, de-duplicated combination
// of Salesman / Company / Product / Customer â€” and returns sales aggregated
// (grouped) by that combination. Layer 1 is required; Layers 2-4 are optional
// ("skip further layers" in the UI just means fewer entries in `layers`).
//
// Single source of truth (post 2026-08 refactor)
// ----------------------------------------------
// Every layer combination now aggregates off `sale_items`, using the
// per-line cumulatives maintained by the recovery flow:
//
//   sale_items.total              â†’ gross_amount    (tax-inclusive line total)
//   sale_items.recovery_discount  â†’ discount        (invariant 4: SUM = sales.total_discount)
//   sale_items.recovered_amount   â†’ recovered_amount(invariant 5: SUM = sales.total_recovered)
//   return_items via subquery     â†’ return_amount   (per sale_item, no duplication)
//
// This kills the drift that the previous two-branch design had: the
// invoice-level path (salesman / customer) and the item-level path
// (company / product) used different sources for Return and Recovered
// and disagreed by the amount of cross-invoice returns + un-attributed
// cash. Now every layer produces the same numbers by construction because
// the underlying per-line columns are what the recovery flow keeps in
// sync with `sales.total_*` on every write (see recoveries.js invariants).
//
// Salesman and Customer live on `sales`, so they're pulled via the
// mandatory JOIN to sales; Product and Company live on `products`, pulled
// via sale_items.product_id â†’ products â†’ companies. No conditional SQL
// paths â€” one query serves every layer combination.

const SALE_SUMMARY_ENTITIES = {
  salesman: { label: 'Salesman', grain: 'invoice' },
  customer: { label: 'Customer', grain: 'invoice' },
  company:  { label: 'Company',  grain: 'item' },
  product:  { label: 'Product',  grain: 'item' },
};

const SALE_SUMMARY_VALUE_COLUMNS = {
  gross_qty: { label: 'Gross Qty', type: 'qty' },
  ret_qty:   { label: 'Ret Qty',   type: 'qty' },
  net_qty:   { label: 'Net Qty',   type: 'qty' },
  gross:     { label: 'Gross',     type: 'money' },
  disc:      { label: 'Disc',      type: 'money' },
  ret:       { label: 'Return',    type: 'money' },
  net:       { label: 'Net',       type: 'money' },
  rec:       { label: 'Recovered', type: 'money' },
};

const SALE_SUMMARY_DEFAULT_VALUE_COLUMNS = ['net_qty', 'gross', 'disc', 'ret', 'net', 'rec'];

// group_by: 'numeric' (default) validates against integer PKs — used for
// salesman_ids / customer_ids / product_ids, all INT AUTO_INCREMENT.
// group_by: 'company' validates against companies.id's format instead —
// VARCHAR(20) alphanumeric codes like 'MVC-0002', not integers. Passing
// company codes through the numeric-only path throws "Invalid id in
// filter list" for every legitimate company id — that was the bug fixed
// 2026-09 for Sale Summary's company_ids and the Profit report's
// entity_ids (when group_by=company).
function parseCsvIds(v, idKind = 'numeric') {
  if (!v) return [];
  const raw = String(v).split(',').map(s => s.trim()).filter(Boolean);
  const pattern = idKind === 'company' ? /^[A-Za-z0-9_-]{1,20}$/ : /^\d+$/;
  const uniq = [];
  const seen = new Set();
  for (const it of raw) {
    if (!pattern.test(it)) throw Object.assign(new Error(`Invalid id in filter list: ${it}`), { status: 400 });
    if (seen.has(it)) continue;
    seen.add(it);
    uniq.push(it);
  }
  return uniq;
}

function parseSaleSummaryValueColumns(param) {
  if (!param) return SALE_SUMMARY_DEFAULT_VALUE_COLUMNS.slice();
  const cols = String(param).split(',').map(s => s.trim()).filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const c of cols) {
    if (!SALE_SUMMARY_VALUE_COLUMNS[c]) throw new Error(`Invalid value column: ${c}`);
    if (seen.has(c)) continue;
    seen.add(c);
    out.push(c);
  }
  if (out.length === 0) throw new Error('At least one value column is required');
  return out;
}

function parseSaleSummaryLayers(layersParam) {
  if (!layersParam) throw new Error('At least one layer is required');
  const keys = String(layersParam).split(',').map(s => s.trim()).filter(Boolean);
  const seen = new Set();
  const layers = [];
  for (const k of keys) {
    if (!SALE_SUMMARY_ENTITIES[k]) throw new Error(`Invalid layer: ${k}`);
    if (seen.has(k)) throw new Error(`Duplicate layer: ${k}`);
    seen.add(k);
    layers.push(k);
  }
  if (layers.length === 0) throw new Error('At least one layer is required');
  if (layers.length > 4) throw new Error('A maximum of 4 layers is supported');
  return layers;
}

async function fetchSaleSummaryData({ from_date, to_date, layers, filters }) {
  // Salesman/Customer come off the sales row; Product/Company come off
  // the sale_items â†’ products join. Both are always available because
  // the query aggregates at sale_item grain regardless of which layers
  // were requested. Unassigned salesmen / uncategorized products render
  // as NULL â†’ the UI/PDF prints "â€”".
  const labelExprs = {
    salesman: 'e_sm.name',
    customer: 'c.name',
    company:  'co.name',
    product:  'p.name',
  };

  const selectCols = layers.map((l, i) => `${labelExprs[l]} AS layer${i + 1}`).join(',\n      ');
  const groupCols  = layers.map((_, i) => `layer${i + 1}`).join(', ');
  // Blank/unassigned values (e.g. no salesman, no company) sort AFTER every
  // real value at that level, instead of MySQL's default of sorting NULL
  // first â€” so "â€”" rows land at the bottom of the report, not the top.
  const orderCols = layers.map((_, i) => `layer${i + 1} IS NULL, layer${i + 1}`).join(', ');

  const params = [];
  let sql = `
    SELECT
      ${selectCols},
      SUM(COALESCE(si.qty, 0) + COALESCE(si.bonus, 0))   AS gross_qty,
      SUM(COALESCE(ri.ret_qty, 0))                        AS return_qty,
      SUM(COALESCE(si.qty, 0) + COALESCE(si.bonus, 0)
        - COALESCE(ri.ret_qty, 0))                      AS net_qty,
      SUM(si.total)                             AS gross_amount,
      SUM(COALESCE(ri.ret_amt, 0))              AS return_amount,
      SUM(si.recovery_discount)                 AS discount,
      SUM(si.total
        - COALESCE(ri.ret_amt, 0)
          - si.recovery_discount)               AS net_amount,
      SUM(si.recovered_amount)                  AS recovered_amount
    FROM sale_items si
    JOIN sales      s    ON si.sale_id     = s.id
    JOIN customers  c    ON s.customer_id  = c.id
    LEFT JOIN employees e_sm ON s.salesman_id = e_sm.id
    JOIN products   p    ON si.product_id  = p.id
    LEFT JOIN companies co ON p.company_id = co.id
    LEFT JOIN (
      SELECT
        sale_item_id,
        SUM(COALESCE(return_amount, 0)) AS ret_amt,
        SUM(COALESCE(qty_returned, 0))  AS ret_qty
        FROM return_items
       GROUP BY sale_item_id
    ) ri ON ri.sale_item_id = si.id
    WHERE 1=1`;
  if (from_date) { sql += ' AND s.date >= ?'; params.push(from_date); }
  if (to_date)   { sql += ' AND s.date <= ?'; params.push(to_date);   }
  if ((filters?.salesman_ids || []).length) {
    sql += ` AND s.salesman_id IN (${filters.salesman_ids.map(() => '?').join(',')})`;
    params.push(...filters.salesman_ids);
  }
  if ((filters?.customer_ids || []).length) {
    sql += ` AND s.customer_id IN (${filters.customer_ids.map(() => '?').join(',')})`;
    params.push(...filters.customer_ids);
  }
  if ((filters?.company_ids || []).length) {
    sql += ` AND p.company_id IN (${filters.company_ids.map(() => '?').join(',')})`;
    params.push(...filters.company_ids);
  }
  if ((filters?.product_ids || []).length) {
    sql += ` AND p.id IN (${filters.product_ids.map(() => '?').join(',')})`;
    params.push(...filters.product_ids);
  }
  sql += ` GROUP BY ${groupCols} ORDER BY ${orderCols}`;

  const [rows] = await db.query(sql, params);
  return rows;
}

router.get('/sale-summary', auth, async (req, res) => {
  try {
    const {
      from_date,
      to_date,
      layers: layersParam,
      salesman_ids,
      customer_ids,
      company_ids,
      product_ids,
    } = req.query;
    checkDateRange(req.query);
    const layers = parseSaleSummaryLayers(layersParam);
    const filters = {
      salesman_ids: parseCsvIds(salesman_ids),
      customer_ids: parseCsvIds(customer_ids),
      company_ids: parseCsvIds(company_ids, 'company'),
      product_ids: parseCsvIds(product_ids),
    };
    const rows = await fetchSaleSummaryData({ from_date, to_date, layers, filters });
    res.json({
      rows,
      layers: layers.map(l => ({ key: l, label: SALE_SUMMARY_ENTITIES[l].label })),
    });
  } catch (err) { res.status(400).json({ message: err.message }); }
});

router.get('/sale-summary/pdf', auth, async (req, res) => {
  try {
    const {
      from_date,
      to_date,
      layers: layersParam,
      value_cols,
      salesman_ids,
      customer_ids,
      company_ids,
      product_ids,
    } = req.query;
    checkDateRange(req.query);
    const layers = parseSaleSummaryLayers(layersParam);
    const valueColumns = parseSaleSummaryValueColumns(value_cols);
    const maxValueColumns = Math.max(0, 10 - layers.length);
    if (valueColumns.length > maxValueColumns) {
      throw new Error(
        `With ${layers.length} tier${layers.length !== 1 ? 's' : ''}, you can select only ${maxValueColumns} value column${maxValueColumns !== 1 ? 's' : ''}.`
      );
    }
    const filters = {
      salesman_ids: parseCsvIds(salesman_ids),
      customer_ids: parseCsvIds(customer_ids),
      company_ids: parseCsvIds(company_ids, 'company'),
      product_ids: parseCsvIds(product_ids),
    };
    const rows = await fetchSaleSummaryData({ from_date, to_date, layers, filters });
    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="sale-summary-report.pdf"');
    generateSaleSummaryPDF(res, {
      rows, from_date, to_date, company,
      layerLabels: layers.map(l => SALE_SUMMARY_ENTITIES[l].label),
      valueColumns,
    });
  } catch (err) { res.status(400).json({ message: err.message }); }
});

// â”€â”€â”€ generateSaleSummaryPDF â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
//
// This report has a different shape than the other three (it's a grouped /
// hierarchical breakdown, not a flat list), so it gets its own layout logic
// rather than reusing the invoice-style column helpers used elsewhere:
//
//  - Column widths are derived as fractions of the actual page content width
//    and the LAST column absorbs any rounding remainder, so the table can
//    never run past the page edge (this was the cause of the overflow bug).
//  - Layer columns get progressively less width from left to right (Layer 1
//    widest, down to the narrowest deepest layer), reflecting that the
//    left-most grouping is the primary one.
//  - Repeated values in an outer layer column are shown once per group
//    (bold, top-aligned) instead of on every row, with the horizontal rule
//    for that column suppressed until the group ends â€” the classic
//    "grouped ledger" look. Every column still gets full vertical rules and
//    the always-changing columns (Sr + the 5 amount columns) still get a
//    horizontal rule on every row.
//  - A subtotal row is inserted whenever the outermost (Layer 1) group ends,
//    with a grand total row at the very end.
//
function generateSaleSummaryPDF(res, { rows, from_date, to_date, company, layerLabels, valueColumns = SALE_SUMMARY_DEFAULT_VALUE_COLUMNS }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName  = company?.name || 'Medivance';
  const left = 40, right = doc.page.width - 40, contentWidth = right - left;
  const footerOpts   = { left, right, contentWidth, companyName };
  const nLayers = layerLabels.length;

  let y = drawReportHeader(doc, {
    company, title: 'SALE SUMMARY REPORT',
    left, right, contentWidth,
  });

  // "Grouped By" sits under the Period line, not as its own header subtitle â€”
  // plain comma-separated text (no arrow glyphs: PDFKit's default Helvetica
  // encoding doesn't have them and renders garbage characters instead).
  y = drawFilterBox(doc, {
    left, contentWidth, y,
    filters: [
      `Period: ${from_date || 'Beginning'}  to  ${to_date || 'Present'}`,
      `Grouped By: ${layerLabels.join(', ')}`,
    ],
  });

  // â”€â”€ Column layout â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Black-and-white-print friendly, whole-number amounts, and layer columns
  // sized by actual content rather than a fixed per-level rule.
  const valColDefs = valueColumns.map((k) => {
    const cfg = SALE_SUMMARY_VALUE_COLUMNS[k] || { label: k, type: 'money' };
    const w = cfg.type === 'qty' ? 42 : (k === 'rec' ? 62 : 56);
    return { key: k, label: cfg.label, type: cfg.type, w };
  });
  // Sr: measured to comfortably fit a 3-digit serial number (up to 999 rows)
  // instead of the 2-digit-only width it had before.
  doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
  const srWidth = Math.ceil(doc.widthOfString('888')) + 8;

  const valueFixedSum = valColDefs.reduce((s, c) => s + c.w, 0);
  const availableForLayers = Math.max(40, contentWidth - srWidth - valueFixedSum);
  const layerMin = availableForLayers / Math.max(1, nLayers) >= 30 ? 30 : 18;

  function measureLayerContentWidths() {
    return layerLabels.map((lbl, i) => {
      doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(TABLE_FONT_SIZE);
      let maxDataW = 0;
      rows.forEach(row => {
        const val = row[`layer${i + 1}`];
        if (val) {
          const w = doc.widthOfString(String(val));
          if (w > maxDataW) maxDataW = w;
        }
      });
      doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE);
      const headerW = doc.widthOfString(lbl);
      return Math.max(maxDataW, headerW);
    });
  }

  const contentWeights = measureLayerContentWidths().map(w => w + 20); // +epsilon so an all-blank column still gets a fair share
  const weightSum = contentWeights.reduce((a, b) => a + b, 0) || 1;
  let layerColWidths = contentWeights.map(w => layerMin + (availableForLayers - layerMin * nLayers) * (w / weightSum));
  layerColWidths = layerColWidths.map(w => Math.round(w));
  const layerUsed = layerColWidths.reduce((a, b) => a + b, 0);
  if (nLayers > 0 && layerUsed !== availableForLayers) {
    layerColWidths[nLayers - 1] += (availableForLayers - layerUsed);
  }

  // Build column x-positions left to right.
  let cx = left;
  const cols = [];
  cols.push({ key: 'sr', label: 'Sr', x: cx, w: srWidth, align: 'left' }); cx += srWidth;
  layerLabels.forEach((lbl, i) => {
    cols.push({ key: `layer${i + 1}`, label: lbl, x: cx, w: layerColWidths[i], align: 'left' });
    cx += layerColWidths[i];
  });
  valColDefs.forEach((c) => {
    cols.push({ key: c.key, label: c.label, x: cx, w: c.w, align: 'right', valueType: c.type });
    cx += c.w;
  });

  const layerColStart = 1;               // index of first layer column in `cols`
  const amtColStart = 1 + nLayers;       // index of first amount column in `cols`
  const pageBottom = getPdfContentBottom(doc);
  // Black only, everywhere â€” this report gets printed on black-and-white
  // office printers, so anything light gray/tinted risks disappearing.
  // Weight/line-thickness (not color) is what signals hierarchy.
  const LINE_COLOR = '#000000';

  function drawVerticalGrid(yTop, yBottom) {
    // Outer frame â€” a rule before Sr and after Recovered â€” is unconditional.
    // Internal dividers (after Sr, after each layer except the last) only
    // appear once there are 2+ layers, same rule as the web UI.
    doc.strokeColor(LINE_COLOR).lineWidth(0.5);
    doc.moveTo(left, yTop).lineTo(left, yBottom).stroke();
    doc.moveTo(right, yTop).lineTo(right, yBottom).stroke();
    if (nLayers <= 1) return;
    const srEdge = cols[0].x + cols[0].w;
    doc.moveTo(srEdge, yTop).lineTo(srEdge, yBottom).stroke();
    for (let li = 0; li < nLayers - 1; li++) {
      const edge = cols[layerColStart + li].x + cols[layerColStart + li].w;
      doc.moveTo(edge, yTop).lineTo(edge, yBottom).stroke();
    }
  }

  function drawHdr(yy) {
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE);
    // Dynamic header height: never clip a wrapped header label, even in
    // edge cases (e.g. 4 layers picked at once, squeezing column widths).
    const hdrH = measureRowHeight(
      doc, cols.map(c => ({ text: c.label, width: c.w - 8 })), TABLE_HDR_H
    );
    // No fill (transparent) and no internal vertical rules between header
    // labels â€” just a frame: black rule above/below, plus a vertical edge
    // at the very start (before Sr) and very end (after Recovered).
    doc.strokeColor(LINE_COLOR).lineWidth(1);
    doc.moveTo(left, yy).lineTo(right, yy).stroke();
    doc.moveTo(left, yy).lineTo(left, yy + hdrH).stroke();
    doc.moveTo(right, yy).lineTo(right, yy + hdrH).stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    cols.forEach(c =>
      doc.text(c.label, c.x + 4, yy + TABLE_TOP_PAD, { width: c.w - 8, align: c.align })
    );
    doc.moveTo(left, yy + hdrH).lineTo(right, yy + hdrH).stroke();
    return yy + hdrH;
  }

  // â”€â”€ Precompute, per row & layer, whether this row starts / ends a group â”€â”€
  // (page-break agnostic â€” purely based on the sorted data itself). Used
  // only to merge repeated values into one visual cell; subtotals are a
  // UI-only feature now (kept out of the printed PDF per feedback).
  const rowKey = (row, i) => Array.from({ length: i + 1 }, (_, k) => row[`layer${k + 1}`] || '').join('\u241F');
  const isGroupStart = rows.map((row, r) =>
    Array.from({ length: nLayers }, (_, i) => r === 0 || rowKey(row, i) !== rowKey(rows[r - 1], i))
  );
  const isGroupEnd = rows.map((row, r) =>
    Array.from({ length: nLayers }, (_, i) => r === rows.length - 1 || rowKey(row, i) !== rowKey(rows[r + 1], i))
  );

  y = drawHdr(y);
  const grandTotal = {
    gross_qty: 0,
    ret_qty: 0,
    net_qty: 0,
    gross: 0,
    disc: 0,
    ret: 0,
    net: 0,
    rec: 0,
  };
  let forcedReopen = new Array(nLayers).fill(false);

  const valueForKey = (row, key) => {
    if (key === 'gross_qty') return parseInt(row.gross_qty, 10) || 0;
    if (key === 'ret_qty') return parseInt(row.return_qty, 10) || 0;
    if (key === 'net_qty') return parseInt(row.net_qty, 10) || 0;
    if (key === 'gross') return parseFloat(row.gross_amount) || 0;
    if (key === 'disc') return parseFloat(row.discount) || 0;
    if (key === 'ret') return parseFloat(row.return_amount) || 0;
    if (key === 'net') return parseFloat(row.net_amount) || 0;
    if (key === 'rec') return parseFloat(row.recovered_amount) || 0;
    return 0;
  };

  const isSparselyShown = new Set(['disc', 'ret', 'rec', 'ret_qty']);
  const fmtVal = (key, n) => {
    const rounded = Math.round(n);
    if (isSparselyShown.has(key) && rounded <= 0) return '\u2014';
    return String(rounded);
  };

  function buildLayerCells(r, reopen) {
    return Array.from({ length: nLayers }, (_, i) =>
      (isGroupStart[r][i] || reopen[i]) ? (rows[r][`layer${i + 1}`] || '\u2014') : ''
    );
  }

  rows.forEach((row, r) => {
    const valNumByKey = Object.fromEntries(valColDefs.map(c => [c.key, valueForKey(row, c.key)]));
    Object.keys(valNumByKey).forEach((k) => { grandTotal[k] += valNumByKey[k]; });

    const srStr = String(r + 1);
    let layerCells = buildLayerCells(r, forcedReopen);
    const valStrByKey = Object.fromEntries(valColDefs.map(c => [c.key, fmtVal(c.key, valNumByKey[c.key])]));

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    let measureCells = [
      { text: srStr, width: cols[0].w - 8 },
      ...layerCells.map((s, li) => ({ text: s, width: cols[layerColStart + li].w - 8 })),
      ...valColDefs.map((c, i) => ({ text: valStrByKey[c.key], width: cols[amtColStart + i].w - 8 })),
    ];
    let rowH = measureRowHeight(doc, measureCells, TABLE_MIN_ROW);

    if (y + rowH > pageBottom) {
      // The page is ending here. If a layer's group is still open (its
      // closing rule hasn't been drawn yet because the group hasn't ended
      // in the data), close it off now at the current page boundary â€”
      // otherwise the last row on this page is left without a bottom rule
      // for that column, and it visually "leaks" into whatever prints
      // below it. The group's value simply reprints at the top of the
      // next page (via forcedReopen below), same as a normal group break.
      doc.strokeColor(LINE_COLOR).lineWidth(0.5);
      for (let li = 0; li < nLayers; li++) {
        if (!isGroupStart[r][li]) {
          doc.moveTo(cols[layerColStart + li].x, y).lineTo(cols[layerColStart + li].x + cols[layerColStart + li].w, y).stroke();
        }
      }
      doc.addPage(); y = doc.page.margins.top; y = drawHdr(y);
      // Any layer still mid-group when the page broke gets its label
      // reprinted at the top of the new page, so the reader never loses
      // track of which group they're looking at.
      forcedReopen = Array.from({ length: nLayers }, (_, i) => !isGroupStart[r][i]);
      layerCells = buildLayerCells(r, forcedReopen);
      measureCells = [
        { text: srStr, width: cols[0].w - 8 },
        ...layerCells.map((s, li) => ({ text: s, width: cols[layerColStart + li].w - 8 })),
        ...valColDefs.map((c, i) => ({ text: valStrByKey[c.key], width: cols[amtColStart + i].w - 8 })),
      ];
      rowH = measureRowHeight(doc, measureCells, TABLE_MIN_ROW);
    }

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    doc.text(srStr, cols[0].x + 4, y + TABLE_TOP_PAD, { width: cols[0].w - 8, lineBreak: false });
    layerCells.forEach((s, li) => {
      if (!s) return; // merged into the group's opening row â€” leave blank
      // Layer 1 (the primary/outermost grouping) is bolded for visual
      // hierarchy; deeper layers stay regular weight. Bold, not color.
      doc.font(li === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
      doc.text(s, cols[layerColStart + li].x + 4, y + TABLE_TOP_PAD, { width: cols[layerColStart + li].w - 8 });
    });
    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    valColDefs.forEach((c, i) => {
      doc.text(valStrByKey[c.key], cols[amtColStart + i].x + 4, y + TABLE_TOP_PAD, {
        width: cols[amtColStart + i].w - 8,
        align: 'right',
        lineBreak: false,
      });
    });

    // Vertical grid for this row's full height, always.
    drawVerticalGrid(y, y + rowH);
    // Horizontal rule: always under Sr + amount columns; under a layer
    // column only once its group has actually ended (so a multi-row group
    // reads as one continuous merged cell instead of being sliced up).
    doc.strokeColor(LINE_COLOR).lineWidth(0.5);
    doc.moveTo(cols[0].x, y + rowH).lineTo(cols[0].x + cols[0].w, y + rowH).stroke();
    layerCells.forEach((_, li) => {
      if (isGroupEnd[r][li]) {
        doc.moveTo(cols[layerColStart + li].x, y + rowH).lineTo(cols[layerColStart + li].x + cols[layerColStart + li].w, y + rowH).stroke();
      }
    });
    doc.moveTo(cols[amtColStart].x, y + rowH).lineTo(right, y + rowH).stroke();

    y += rowH;
    forcedReopen = new Array(nLayers).fill(false);
  });

  // â”€â”€ Grand total â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (y + TABLE_MIN_ROW + 10 > pageBottom) { doc.addPage(); y = doc.page.margins.top; y = drawHdr(y); }
  y += 4;
  doc.strokeColor(LINE_COLOR).lineWidth(1.25);
  doc.moveTo(left, y).lineTo(right, y).stroke();
  y += 6;
  const gt = Object.fromEntries(valColDefs.map(c => [c.key, fmtVal(c.key, grandTotal[c.key]) ]));
  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE + 0.5).fillColor('#000');
  const totalLabelWidth = cols[amtColStart].x - cols[0].x;
  doc.text('GRAND TOTAL', cols[0].x + 4, y, { width: totalLabelWidth - 8, lineBreak: false });
  valColDefs.forEach((c, i) => {
    doc.text(gt[c.key], cols[amtColStart + i].x + 4, y, {
      width: cols[amtColStart + i].w - 8,
      align: 'right',
      lineBreak: false,
    });
  });

  stampPdfFootersOnAllPages(doc, footerOpts);
  doc.flushPages();
  doc.end();
}


// â”€â”€â”€ Sale & Stock Report â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
//
// Product-level "how much did we have, buy, sell, take back, and end with"
// report over a date window, with an optional company filter.
//
// Columns (all consolidated across batches for a product):
//   Sr | Product | Pack Size | Opening | Purchase | Adjustment |
//   Gross Sale | Return | Net Sale (Unit) | Net Sale (Value) | Closing
//
// Balance identity (always holds by construction)
// -----------------------------------------------
//   Closing = Opening + Purchase + Adjustment âˆ’ Gross Sale + Return
//
//   "Purchase" is a physical INFLOW column â€” units purchased in the period
//   plus units yielded from manufacturing (mfg_yield_items with
//   added_to_inventory=1). Both are treated the same by the balance
//   identity because they add sellable stock to inventory.
//
//   "Adjustment" is a SIGNED column carrying the NET manual/adjustment
//   movement in the period (Add Inventory Manually, Edit Inventory Â±, and
//   the rare `adjustment` ref_type). Positive = stock added, negative =
//   stock removed. Split into its own column so the identity holds and
//   nothing gets silently swept into Opening/Closing.
//
// Key rules
// ---------
//  1. Batches are NEVER split. One row per product.
//  2. `Gross Sale (qty)`   = SUM(sale_items.qty + bonus)  where sales.date âˆˆ window.
//     Bonus units come off the shelves, so they count.
//  3. `Return (qty)`       = SUM(return_items.qty_returned) where recoveries.date âˆˆ window.
//     A return may hit an invoice from any earlier period.
//  4. `Purchase (qty)`     = SUM(purchase_items.qty + bonus) where purchases.date âˆˆ window
//                          + SUM(mfg_yield_items.units_manufactured) where mfg_yields.created_at âˆˆ window
//                            AND mfg_yield_items.added_to_inventory = 1.
//  5. `Adjustment (qty)`   = SUM(qty_in - qty_out) from inventory_movements
//                            where movement_date âˆˆ window
//                            AND ref_type IN ('inventory_manual','adjustment').
//  6. `Net Sale (Value)`   = SUM(sale_items.total)         [sales.date filter]
//                          âˆ’ SUM(recovery_items.discount_given) [recoveries.date filter]
//                          âˆ’ SUM(return_items.return_amount)    [recoveries.date filter]
//     This deliberately does NOT do (net_units Ã— standard_rate) â€” that
//     approach silently drops line-level and recovery-time discounts.
//  7. `Opening Stock` at from_date is reconstructed from CURRENT physical
//     stock by rolling back every activity from from_date onwards, using
//     SOURCE TABLES (sales, returns, purchases, mfg_yields) â€” not the
//     inventory_movements journal. This makes the report reliable across
//     the 2026-08-22 refactor boundary, since source tables carry the
//     full historical record while the journal only covers post-refactor
//     movements. Manual `inventory_manual` and `adjustment` corrections
//     still come from inventory_movements (it's the only source of truth
//     for those):
//        opening = current_stock
//                + sales_since_D             [add back what was sold]
//                âˆ’ returns_since_D           [subtract returns received]
//                âˆ’ purchases_since_D         [subtract purchases received]
//                âˆ’ mfg_since_D               [subtract manufacturing yields]
//                âˆ’ manual_net_since_D        [subtract net manual movements]
//  8. `Closing Stock` is derived from the same source aggregates, so the
//     balance identity above is EXACT â€” no drift between rows and totals.
//     When to_date = today, Closing exactly matches current physical stock.
//
// Required inputs
// ---------------
//  Both from_date and to_date are REQUIRED. An unbounded window produces
//  nonsensical numbers (opening = current physical stock, gross = every
//  sale ever), which is exactly the shipping bug this rewrite fixes.
//
// Idle-product filter
// -------------------
//  Products with zero opening AND zero activity in the window are hidden
//  so the operator sees only movers/holders.
//
// SQL naming convention (defensive)
// ---------------------------------
//  Every derived-table column is given a UNIQUE alias that is NOT reused
//  as an outer SELECT alias anywhere in the statement. This is deliberate:
//  if a derived table's column has the same name as an outer SELECT alias,
//  MySQL's HAVING clause resolution can pick either one (server-version
//  and sql_mode dependent), which caused a "purchase_qty always 0"
//  regression. Aliases: `qty_after_*` for roll-back subqueries,
//  `qty_in_*` for in-period aggregates, `val_*` for values.

async function fetchSaleAndStockReportData({ from_date, to_date, company_id }) {
  if (!from_date || !to_date) {
    const err = new Error('from_date and to_date are required');
    err.status = 400;
    throw err;
  }

  const params = [];
  //   openingCutoff â€” used 5x (sales_since, returns_since, purchases_since,
  //                            mfg_since, manual_net_since)
  //   winFrom/winTo â€” used 7x (gross, return, purchase, mfg, manual (in
  //                            period), gross_value, discount_value,
  //                            return_value)
  const openingCutoff = from_date;
  const winFrom       = from_date;
  const winTo         = to_date;

  // Roll-back subqueries (one push per subquery param) â€” one placeholder per ?
  // in the SQL below, in top-to-bottom order.
  params.push(openingCutoff);                    // sRB   sales_since
  params.push(openingCutoff);                    // reRB  returns_since
  params.push(openingCutoff);                    // puRB  purchases_since
  params.push(openingCutoff);                    // mfRB  mfg_since
  params.push(openingCutoff);                    // mnRB  manual_since
  params.push(winFrom, winTo);                   // sIn   gross_qty (in period)
  params.push(winFrom, winTo);                   // reIn  return_qty (in period)
  params.push(winFrom, winTo);                   // puIn  purchase_qty (in period)
  params.push(winFrom, winTo);                   // mfIn  mfg_qty (in period)
  params.push(winFrom, winTo);                   // mnIn  manual_qty (in period)
  params.push(winFrom, winTo);                   // gvIn  gross_value
  params.push(winFrom, winTo);                   // dgIn  discount_value
  params.push(winFrom, winTo);                   // rvIn  return_value

  let sql = `
    SELECT
      p.id                                              AS product_id,
      p.name                                            AS product_name,
      p.pack_size                                       AS pack_size,
      p.company_id                                      AS company_id,
      co.name                                           AS company_name,
      (
        COALESCE(inv.total_qty,           0)
        + COALESCE(sRB.qty_after_sale,    0)
        - COALESCE(reRB.qty_after_ret,    0)
        - COALESCE(puRB.qty_after_pur,    0)
        - COALESCE(mfRB.qty_after_mfg,    0)
        - COALESCE(mnRB.qty_after_manual, 0)
      )                                                 AS opening_stock,
      COALESCE(sIn.qty_in_gross,           0)           AS gross_qty,
      COALESCE(reIn.qty_in_return,         0)           AS return_qty,
      (COALESCE(puIn.qty_in_purchase,      0)
        + COALESCE(mfIn.qty_in_mfg,        0))          AS purchase_qty,
      COALESCE(mnIn.qty_in_manual,         0)           AS adjustment_qty,
      COALESCE(gvIn.val_gross,             0)           AS gross_value,
      COALESCE(dgIn.val_discount,          0)           AS discount_value,
      COALESCE(rvIn.val_return,            0)           AS return_value
    FROM products p
    LEFT JOIN companies co ON co.id = p.company_id
    LEFT JOIN (
      SELECT product_id, SUM(qty) AS total_qty
        FROM inventory
       GROUP BY product_id
    ) inv ON inv.product_id = p.id

    /* -- Roll-back subqueries: everything on or after from_date, per product.
       Alias suffix "RB" (roll-back). Every projected column has a UNIQUE
       name that is NOT reused as an outer SELECT alias -- defensive against
       MySQL HAVING/reference ambiguity that has caused zeroed columns on
       some deployments. */

    LEFT JOIN (
      SELECT si.product_id,
             SUM(COALESCE(si.qty, 0) + COALESCE(si.bonus, 0)) AS qty_after_sale
        FROM sale_items si
        JOIN sales sh ON sh.id = si.sale_id
       WHERE sh.date >= ?
       GROUP BY si.product_id
    ) sRB ON sRB.product_id = p.id
    LEFT JOIN (
      SELECT ri.product_id, SUM(COALESCE(ri.qty_returned, 0)) AS qty_after_ret
        FROM return_items ri
        JOIN recoveries  rh ON rh.id = ri.recovery_id
       WHERE rh.date >= ?
       GROUP BY ri.product_id
    ) reRB ON reRB.product_id = p.id
    LEFT JOIN (
      SELECT pi.product_id,
             SUM(COALESCE(pi.qty, 0) + COALESCE(pi.bonus, 0)) AS qty_after_pur
        FROM purchase_items pi
        JOIN purchases ph ON ph.id = pi.purchase_id
       WHERE ph.date >= ?
       GROUP BY pi.product_id
    ) puRB ON puRB.product_id = p.id
    LEFT JOIN (
      SELECT myi.product_id, SUM(COALESCE(myi.units_manufactured, 0)) AS qty_after_mfg
        FROM mfg_yield_items myi
        JOIN mfg_yields      myh ON myh.id = myi.yield_id
       WHERE DATE(myh.created_at) >= ?
         AND myi.added_to_inventory = 1
       GROUP BY myi.product_id
    ) mfRB ON mfRB.product_id = p.id
    LEFT JOIN (
      SELECT im.product_id,
             SUM(COALESCE(im.qty_in, 0) - COALESCE(im.qty_out, 0)) AS qty_after_manual
        FROM inventory_movements im
       WHERE im.movement_date >= ?
         AND im.ref_type IN ('inventory_manual', 'adjustment')
       GROUP BY im.product_id
    ) mnRB ON mnRB.product_id = p.id

    /* -- In-period aggregates, per product. Alias suffix "In". Every
       projected column uses a UNIQUE name distinct from outer aliases. */

    LEFT JOIN (
      SELECT si.product_id,
             SUM(COALESCE(si.qty, 0) + COALESCE(si.bonus, 0)) AS qty_in_gross
        FROM sale_items si
        JOIN sales sh ON sh.id = si.sale_id
       WHERE sh.date BETWEEN ? AND ?
       GROUP BY si.product_id
    ) sIn ON sIn.product_id = p.id
    LEFT JOIN (
      SELECT ri.product_id, SUM(COALESCE(ri.qty_returned, 0)) AS qty_in_return
        FROM return_items ri
        JOIN recoveries  rh ON rh.id = ri.recovery_id
       WHERE rh.date BETWEEN ? AND ?
       GROUP BY ri.product_id
    ) reIn ON reIn.product_id = p.id
    LEFT JOIN (
      SELECT pi.product_id,
             SUM(COALESCE(pi.qty, 0) + COALESCE(pi.bonus, 0)) AS qty_in_purchase
        FROM purchase_items pi
        JOIN purchases ph ON ph.id = pi.purchase_id
       WHERE ph.date BETWEEN ? AND ?
       GROUP BY pi.product_id
    ) puIn ON puIn.product_id = p.id
    LEFT JOIN (
      SELECT myi.product_id, SUM(COALESCE(myi.units_manufactured, 0)) AS qty_in_mfg
        FROM mfg_yield_items myi
        JOIN mfg_yields      myh ON myh.id = myi.yield_id
       WHERE DATE(myh.created_at) BETWEEN ? AND ?
         AND myi.added_to_inventory = 1
       GROUP BY myi.product_id
    ) mfIn ON mfIn.product_id = p.id
    LEFT JOIN (
      SELECT im.product_id,
             SUM(COALESCE(im.qty_in, 0) - COALESCE(im.qty_out, 0)) AS qty_in_manual
        FROM inventory_movements im
       WHERE im.movement_date BETWEEN ? AND ?
         AND im.ref_type IN ('inventory_manual', 'adjustment')
       GROUP BY im.product_id
    ) mnIn ON mnIn.product_id = p.id

    /* -- Value aggregates. Alias prefix "val_". */

    LEFT JOIN (
      SELECT si.product_id, SUM(COALESCE(si.total, 0)) AS val_gross
        FROM sale_items si
        JOIN sales sh ON sh.id = si.sale_id
       WHERE sh.date BETWEEN ? AND ?
       GROUP BY si.product_id
    ) gvIn ON gvIn.product_id = p.id
    LEFT JOIN (
      SELECT rci.product_id, SUM(COALESCE(rci.discount_given, 0)) AS val_discount
        FROM recovery_items rci
        JOIN recoveries    rh ON rh.id = rci.recovery_id
       WHERE rh.date BETWEEN ? AND ?
       GROUP BY rci.product_id
    ) dgIn ON dgIn.product_id = p.id
    LEFT JOIN (
      SELECT ri.product_id, SUM(COALESCE(ri.return_amount, 0)) AS val_return
        FROM return_items ri
        JOIN recoveries  rh ON rh.id = ri.recovery_id
       WHERE rh.date BETWEEN ? AND ?
       GROUP BY ri.product_id
    ) rvIn ON rvIn.product_id = p.id
    WHERE 1 = 1
  `;
  if (company_id) { sql += ' AND p.company_id = ?'; params.push(company_id); }
  // HAVING references outer SELECT aliases only; each alias is unique
  // across the whole statement so MySQL cannot resolve to a subquery
  // column by accident.
  sql += `
    HAVING opening_stock  <> 0
        OR gross_qty       > 0
        OR return_qty      > 0
        OR purchase_qty    > 0
        OR adjustment_qty <> 0
    ORDER BY p.name ASC
  `;

  const [rows] = await db.query(sql, params);
  // Round money to 2 decimals per AGENTS.md convention; qtys are integers.
  const money2 = (n) => Math.round(parseFloat(n || 0) * 100) / 100;
  return rows.map(r => {
    const opening   = parseInt(r.opening_stock,  10) || 0;
    const purchase  = parseInt(r.purchase_qty,   10) || 0;
    const adjust    = parseInt(r.adjustment_qty, 10) || 0;
    const gross     = parseInt(r.gross_qty,      10) || 0;
    const ret       = parseInt(r.return_qty,     10) || 0;
    const gross_v   = parseFloat(r.gross_value)    || 0;
    const disc_v    = parseFloat(r.discount_value) || 0;
    const ret_v     = parseFloat(r.return_value)   || 0;
    return {
      product_id:     r.product_id,
      product_name:   r.product_name,
      pack_size:      r.pack_size || '',
      company_id:     r.company_id,
      company_name:   r.company_name || '',
      opening_stock:  opening,
      purchase_qty:   purchase,
      adjustment_qty: adjust,
      gross_qty:      gross,
      return_qty:     ret,
      net_sale_unit:  gross - ret,
      net_sale_value: money2(gross_v - disc_v - ret_v),
      closing_stock:  opening + purchase + adjust - gross + ret,
    };
  });
}

router.get('/sale-stock-report', auth, async (req, res) => {
  try {
    const { from_date, to_date, company_id } = req.query;
    checkDateRange(req.query, { required: true });
    const rows = await fetchSaleAndStockReportData({
      from_date, to_date,
      company_id: company_id || null,
    });
    res.json({ rows });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message });
  }
});

router.get('/sale-stock-report/pdf', auth, async (req, res) => {
  try {
    const { from_date, to_date, company_id, stock_mode } = req.query;
    checkDateRange(req.query, { required: true });
    const rows = await fetchSaleAndStockReportData({
      from_date, to_date,
      company_id: company_id || null,
    });
    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');
    let companyLabel = 'All Companies';
    if (company_id) {
      const [c] = await db.query('SELECT name FROM companies WHERE id=?', [company_id]);
      companyLabel = c[0]?.name || String(company_id);
    }
    // Whitelist the mode; anything else falls back to 'split' (the pre-toggle
    // behaviour so old bookmarks keep working).
    const mode = ['none', 'split', 'combined'].includes(stock_mode) ? stock_mode : 'split';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="sale-stock-report.pdf"');
    generateSaleAndStockReportPDF(res, { rows, from_date, to_date, companyLabel, company, mode });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message });
  }
});

// â”€â”€â”€ generateSaleAndStockReportPDF â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
//
// Same typography and structure as the other reports (same font/row height,
// same header + filter box + column-based table + total row). Numeric
// columns are right-aligned; product name flexes.
//
// `mode` (from the UI Split/Combined/None toggle) drives which inflow
// columns are drawn:
//   'none'     â†’ neither Pur nor Adj (compact "sales-only" view)
//   'split'    â†’ separate Pur and Adj columns
//   'combined' â†’ single "Pur+Adj" column (their signed sum)
//
// Column labels are deliberately terse (Pack, Pur, Adj, Gross, Net) so
// numeric widths dominate the layout rather than headers wrapping.
function generateSaleAndStockReportPDF(res, {
  rows, from_date, to_date, companyLabel, company, mode = 'none',
}) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName = company?.name || 'Medivance';
  const left = 40, right = doc.page.width - 40, contentWidth = right - left;
  const footerOpts  = { left, right, contentWidth, companyName };

  let y = drawReportHeader(doc, {
    company, title: 'SALE & STOCK REPORT',
    subtitle: 'Inventory & Revenue Performance',
    left, right, contentWidth,
  });

  y = drawFilterBox(doc, {
    left, contentWidth, y,
    filters: [
      `Period: ${from_date}  to  ${to_date}`,
      `Company: ${companyLabel}`,
    ],
  });

  // Column definitions â€” keyed so we can conditionally insert/remove
  // in-flow columns without index math drifting.
  const inflowDefs =
    mode === 'split'    ? [
      { key: 'pur',    label: 'Pur.',      w: 42, align: 'right' },
      { key: 'adj',    label: 'Adj.',      w: 42, align: 'right' },
    ]
    : mode === 'combined' ? [
      { key: 'inflow', label: 'Pur./Adj.',  w: 58, align: 'right' },
    ]
    : [];

  const colDefs = [
    { key: 'sr',    label: 'Sr',          w: 22 },
    { key: 'name',  label: 'Product',     w: 'flex' },
    { key: 'pack',  label: 'Pack',        w: 40 },
    { key: 'open',  label: 'Opening',     w: 48, align: 'right' },
    ...inflowDefs,
    { key: 'gross', label: 'Gross',       w: 48, align: 'right' },
    { key: 'ret',   label: 'Return',      w: 46, align: 'right' },
    { key: 'netu',  label: 'Net',         w: 44, align: 'right' },
    { key: 'netv',  label: 'Net (Value)', w: 68, align: 'right' },
    { key: 'close', label: 'Closing',     w: 48, align: 'right' },
  ];

  const cols   = buildPdfColumns(left, contentWidth, colDefs);
  const colBy  = Object.fromEntries(colDefs.map((d, i) => [d.key, cols[i]]));

  const pageBottom = getPdfContentBottom(doc);

  function drawHdr(yy) {
    doc.moveTo(left, yy).lineTo(right, yy).lineWidth(1).strokeColor('#000').stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    cols.forEach(c =>
      doc.text(c.label, c.x + 2, yy + TABLE_TOP_PAD, { width: c.w - 4, align: c.align, lineBreak: false })
    );
    doc.moveTo(left, yy + TABLE_HDR_H).lineTo(right, yy + TABLE_HDR_H).stroke();
    return yy + TABLE_HDR_H;
  }

  y = drawHdr(y);
  const totals = { opening: 0, purchase: 0, adjust: 0, gross: 0, ret: 0, netU: 0, netV: 0, closing: 0 };

  // Format a signed integer, blank when zero â€” matches on-screen "â€”"
  // convention but keeps PDF cells clean (no em-dash noise).
  const fmtQty  = (n) => (n === 0 ? '' : String(n));
  const fmtSign = (n) => (n === 0 ? '' : (n > 0 ? String(n) : String(n))); // signed already

  rows.forEach((row, i) => {
    totals.opening  += row.opening_stock;
    totals.purchase += row.purchase_qty;
    totals.adjust   += row.adjustment_qty;
    totals.gross    += row.gross_qty;
    totals.ret      += row.return_qty;
    totals.netU     += row.net_sale_unit;
    totals.netV     += row.net_sale_value;
    totals.closing  += row.closing_stock;

    const inflowSum = (row.purchase_qty || 0) + (row.adjustment_qty || 0);
    const cellText = {
      sr:     String(i + 1),
      name:   row.product_name || '',
      pack:   row.pack_size    || '',
      open:   String(row.opening_stock),
      pur:    fmtQty(row.purchase_qty),
      adj:    fmtSign(row.adjustment_qty),
      inflow: fmtSign(inflowSum),
      gross:  fmtQty(row.gross_qty),
      ret:    fmtQty(row.return_qty),
      netu:   String(row.net_sale_unit),
      netv:   Number(row.net_sale_value).toFixed(2),
      close:  String(row.closing_stock),
    };

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    const rowH = measureRowHeight(doc,
      colDefs.map(d => ({ text: cellText[d.key], width: colBy[d.key].w - 4 })),
      TABLE_MIN_ROW,
    );

    if (y + rowH > pageBottom) { doc.addPage(); y = doc.page.margins.top; y = drawHdr(y); }

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    colDefs.forEach(d => {
      const c = colBy[d.key];
      const opts = { width: c.w - 4, lineBreak: d.key === 'name' ? undefined : false };
      if (d.align) opts.align = d.align;
      doc.text(cellText[d.key], c.x + 2, y + TABLE_TOP_PAD, opts);
    });
    y += rowH;
  });

  doc.moveTo(left, y).lineTo(right, y).stroke();
  y += 8;
  y = ensureSpace(doc, y, 24);

  // TOTAL row â€” label spans Product cell; numerics sit under their columns.
  const totalCells = {
    open:   String(totals.opening),
    pur:    fmtQty(totals.purchase),
    adj:    fmtSign(totals.adjust),
    inflow: fmtSign(totals.purchase + totals.adjust),
    gross:  String(totals.gross),
    ret:    String(totals.ret),
    netu:   String(totals.netU),
    netv:   Number(totals.netV).toFixed(2),
    close:  String(totals.closing),
  };

  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE);
  doc.text('TOTAL', colBy.name.x + 2, y, { width: colBy.name.w - 4, lineBreak: false });
  Object.keys(totalCells).forEach(key => {
    const c = colBy[key];
    if (!c) return; // column not present in this mode (pur/adj/inflow)
    doc.text(totalCells[key], c.x + 2, y, { width: c.w - 4, align: 'right', lineBreak: false });
  });

  stampPdfFootersOnAllPages(doc, footerOpts);
  doc.flushPages();
  doc.end();
}

// ─── Batch Activity report data ────────────────────────────────────────────
//
// Per-(product, batch) activity register: one row per sale line drawn from
// the specified batch in the date window, alongside customer, ship-to
// address, and the QUANTITIES that flowed for this batch:
//
//   Gross Qty    = sale_items.qty + sale_items.bonus   (bonus units come
//                                                        off the shelves,
//                                                        so they count —
//                                                        matches the Sale
//                                                        & Stock report's
//                                                        gross definition)
//   Return Qty   = SUM(return_items.qty_returned) per sale_item
//   Received Qty = Gross Qty − Return Qty
//
// This report is deliberately about UNITS moved, not money — the operator
// uses it to reconcile physical batch flow (invoiced vs. returned vs.
// kept). Values live in other reports (Sales / Sale Summary).

async function fetchBatchActivityData({ product_id, batch_no, from_date, to_date }) {
  if (!product_id || !batch_no) {
    const err = new Error('product_id and batch_no are required');
    err.status = 400;
    throw err;
  }

  // Ship-to = customer.address, falling back to area/city so a blank
  // address doesn't leave a dead cell.
  const params = [product_id, batch_no];
  let sql = `
    SELECT
      s.id            AS sale_id,
      s.date          AS date,
      s.invoice_no    AS invoice_no,
      cu.name         AS customer_name,
      COALESCE(NULLIF(TRIM(cu.address), ''),
               NULLIF(TRIM(CONCAT_WS(', ', a.name, ci.name)), ''),
               '')    AS ship_to,
      (COALESCE(si.qty, 0) + COALESCE(si.bonus, 0)) AS gross_qty,
      COALESCE(ri.ret_qty, 0)                        AS return_qty
    FROM sale_items si
    JOIN sales     s  ON s.id = si.sale_id
    JOIN customers cu ON cu.id = s.customer_id
    LEFT JOIN cities ci ON ci.id = cu.city_id
    LEFT JOIN areas  a  ON a.id  = cu.area_id
    LEFT JOIN (
      SELECT sale_item_id, SUM(COALESCE(qty_returned, 0)) AS ret_qty
        FROM return_items
       GROUP BY sale_item_id
    ) ri ON ri.sale_item_id = si.id
    WHERE si.product_id = ? AND si.batch_no = ?
  `;
  if (from_date) { sql += ' AND s.date >= ?'; params.push(from_date); }
  if (to_date)   { sql += ' AND s.date <= ?'; params.push(to_date);   }
  sql += ' ORDER BY s.date ASC, s.id ASC';

  const [raw] = await db.query(sql, params);

  const rows = raw.map(r => {
    const gross = parseInt(r.gross_qty,  10) || 0;
    const ret   = parseInt(r.return_qty, 10) || 0;
    return {
      sale_id:       r.sale_id,
      date:          r.date,
      invoice_no:    r.invoice_no,
      customer_name: r.customer_name || '',
      ship_to:       r.ship_to || '',
      gross_qty:     gross,
      return_qty:    ret,
      received_qty:  gross - ret,
    };
  });

  const totals = rows.reduce((t, r) => ({
    gross_qty:    t.gross_qty    + r.gross_qty,
    return_qty:   t.return_qty   + r.return_qty,
    received_qty: t.received_qty + r.received_qty,
  }), { gross_qty: 0, return_qty: 0, received_qty: 0 });

  return { rows, totals };
}

router.get('/batch-activity', auth, async (req, res) => {
  try {
    const { product_id, batch_no, from_date, to_date } = req.query;
    checkDateRange(req.query);
    const data = await fetchBatchActivityData({ product_id, batch_no, from_date, to_date });
    res.json(data);
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message });
  }
});

router.get('/batch-activity/pdf', auth, async (req, res) => {
  try {
    const { product_id, batch_no, from_date, to_date } = req.query;
    checkDateRange(req.query);
    const data = await fetchBatchActivityData({ product_id, batch_no, from_date, to_date });
    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');

    // Resolve product name for the filter-box label; batch_no is used verbatim.
    let productLabel = String(product_id);
    const [pr] = await db.query('SELECT name, pack_size FROM products WHERE id=?', [product_id]);
    if (pr[0]) {
      productLabel = pr[0].name + (pr[0].pack_size ? `  ·  ${pr[0].pack_size}` : '');
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="batch-activity-${String(batch_no).replace(/[^a-z0-9]+/gi, '-')}.pdf"`
    );
    generateBatchActivityPDF(res, {
      rows: data.rows,
      totals: data.totals,
      from_date, to_date,
      productLabel,
      batchLabel: batch_no,
      company,
    });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message });
  }
});

// ─── generateBatchActivityPDF ──────────────────────────────────────────────
//
// Mirrors generateSalesReportPDF: same header + filter box, same
// column-driven table (buildPdfColumns), same TABLE_* typography, same
// TOTAL row placement. Only the column set and filter labels differ.
//
// Column widths are chosen so Customer gets meaningfully more room than
// Ship-To: customers are the primary identifier the operator scans down,
// while ship-to addresses are secondary context that can afford to wrap.
// Both text columns still wrap freely (measureRowHeight grows the row),
// so long addresses print in full without being truncated. Qty columns
// are narrower than money columns would be — they only hold integers.

function generateBatchActivityPDF(res, {
  rows, totals, from_date, to_date, productLabel, batchLabel, company,
}) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName  = company?.name || 'Medivance';
  const left = 40, right = doc.page.width - 40, contentWidth = right - left;
  const footerOpts   = { left, right, contentWidth, companyName };

  let y = drawReportHeader(doc, {
    company, title: 'BATCH ACTIVITY REPORT', subtitle: 'Product · Batch · Sales Activity',
    left, right, contentWidth,
  });

  y = drawFilterBox(doc, {
    left, contentWidth, y,
    filters: [
      `Period: ${from_date || 'Beginning'}  to  ${to_date || 'Present'}`,
      `Product: ${productLabel}`,
      `Batch: ${batchLabel}`,
    ],
  });

  // Layout: Customer is the flex column so it soaks up any remaining
  // horizontal space (widest of the text columns). Ship-To has a fixed
  // width tuned to hold typical Pakistani pharmacy addresses in 2-3
  // wrapped lines without stealing space from Customer. Qty columns
  // are integer-only, so 44pt is plenty (fits 6-digit qtys comfortably).
  const cols = buildPdfColumns(left, contentWidth, [
    { label: 'Sr',           w: 20 },
    { label: 'Date',         w: 54 },
    { label: 'Invoice',      w: 58 },
    { label: 'Customer',     w: 'flex' },
    { label: 'Ship-To',      w: 118 },
    { label: 'Gross Qty',    w: 46, align: 'right' },
    { label: 'Return Qty',   w: 52, align: 'right' },
    { label: 'Received Qty', w: 62, align: 'right' },
  ]);

  const pageBottom = getPdfContentBottom(doc);

  function drawHdr(yy) {
    doc.moveTo(left, yy).lineTo(right, yy).lineWidth(1).strokeColor('#000').stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    cols.forEach(c =>
      doc.text(c.label, c.x + 2, yy + TABLE_TOP_PAD, { width: c.w - 4, align: c.align, lineBreak: false })
    );
    doc.moveTo(left, yy + TABLE_HDR_H).lineTo(right, yy + TABLE_HDR_H).stroke();
    return yy + TABLE_HDR_H;
  }

  y = drawHdr(y);

  rows.forEach((row, i) => {
    const gross = parseInt(row.gross_qty,    10) || 0;
    const ret   = parseInt(row.return_qty,   10) || 0;
    const recv  = parseInt(row.received_qty, 10) || 0;

    const srStr      = String(i + 1);
    const dateStr    = formatDatePKT(row.date);
    const invoiceStr = row.invoice_no    || '\u2014';
    const custStr    = row.customer_name || '\u2014';
    const shipStr    = row.ship_to       || '\u2014';
    const grossStr   = String(gross);
    const retStr     = ret > 0 ? String(ret) : '\u2014';
    const recvStr    = String(recv);

    // Must set font before measuring
    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    const rowH = measureRowHeight(doc, [
      { text: srStr,      width: cols[0].w - 4 },
      { text: dateStr,    width: cols[1].w - 4 },
      { text: invoiceStr, width: cols[2].w - 4 },
      { text: custStr,    width: cols[3].w - 4 },  // flex col — wraps
      { text: shipStr,    width: cols[4].w - 4 },  // fixed 118pt — wraps
      { text: grossStr,   width: cols[5].w - 4 },
      { text: retStr,     width: cols[6].w - 4 },
      { text: recvStr,    width: cols[7].w - 4 },
    ], TABLE_MIN_ROW);

    if (y + rowH > pageBottom) { doc.addPage(); y = doc.page.margins.top; y = drawHdr(y); }

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    doc.text(srStr,      cols[0].x + 2, y + TABLE_TOP_PAD, { width: cols[0].w - 4, lineBreak: false });
    doc.text(dateStr,    cols[1].x + 2, y + TABLE_TOP_PAD, { width: cols[1].w - 4, lineBreak: false });
    doc.text(invoiceStr, cols[2].x + 2, y + TABLE_TOP_PAD, { width: cols[2].w - 4, lineBreak: false });
    doc.text(custStr,    cols[3].x + 2, y + TABLE_TOP_PAD, { width: cols[3].w - 4 }); // wraps freely
    doc.text(shipStr,    cols[4].x + 2, y + TABLE_TOP_PAD, { width: cols[4].w - 4 }); // wraps freely
    doc.text(grossStr,   cols[5].x + 2, y + TABLE_TOP_PAD, { width: cols[5].w - 4, align: 'right', lineBreak: false });
    doc.text(retStr,     cols[6].x + 2, y + TABLE_TOP_PAD, { width: cols[6].w - 4, align: 'right', lineBreak: false });
    doc.text(recvStr,    cols[7].x + 2, y + TABLE_TOP_PAD, { width: cols[7].w - 4, align: 'right', lineBreak: false });
    y += rowH;
  });

  doc.moveTo(left, y).lineTo(right, y).stroke();
  y += 8;
  y = ensureSpace(doc, y, 24);

  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE);
  doc.text('TOTAL',                                cols[3].x + 2, y, { width: cols[3].w - 4, lineBreak: false });
  doc.text(String(totals.gross_qty    || 0),       cols[5].x + 2, y, { width: cols[5].w - 4, align: 'right', lineBreak: false });
  doc.text(String(totals.return_qty   || 0),       cols[6].x + 2, y, { width: cols[6].w - 4, align: 'right', lineBreak: false });
  doc.text(String(totals.received_qty || 0),       cols[7].x + 2, y, { width: cols[7].w - 4, align: 'right', lineBreak: false });

  stampPdfFootersOnAllPages(doc, footerOpts);
  doc.flushPages();
  doc.end();
}

// ─── Product Sales Report data ─────────────────────────────────────────────
//
// One row per product with any sales activity in the window. Aggregates
// at product grain (not company / not batch), so a product sold across
// multiple batches contributes ONE row with summed qty / revenue / cost.
//
// Definitions (locked with the user — do not "improve" without asking):
//
//   Return date basis  = sale-date window. A return counts only if the
//                        parent invoice is dated in the window; when it
//                        was actually processed is irrelevant. This lets
//                        us use `sale_items.returned_qty` (cumulative
//                        all-time) safely: since we filter by sales.date
//                        IN window, every included sale_item's returns
//                        (all of which happened at or after the sale
//                        date) belong to the window's activity.
//
//   Gross Qty          = SUM(si.qty + si.bonus)
//                        Bonus units come off the shelf, so they count
//                        (same convention as Sale & Stock / Batch
//                        Activity).
//
//   Return Qty         = SUM(si.returned_qty)
//   Net Sold Qty       = Gross Qty − Return Qty
//
//   Net Revenue        = SUM(si.total − si.recovery_discount)
//                        − SUM(return_items.return_amount)
//                        Matches the Sale Summary report's "Net" column.
//                        Billed revenue view — independent of whether
//                        cash was collected.
//
//   COGS               = SUM((si.qty + si.bonus − si.returned_qty)
//                            × si.purchase_rate_snapshot)
//                        Uses the frozen per-line snapshot (AGENTS.md-
//                        blessed cost basis — Profit report depends on
//                        it). Bonus units are costed (they came off the
//                        shelf at that batch's cost).
//
//   Gross Profit       = Net Revenue − COGS
//
// Line-level items with NULL purchase_rate_snapshot (legacy pre-2026
// invoices) contribute 0 COGS. These lines will visibly inflate Gross
// Profit but there's no cost history to reconstruct them — we don't
// silently paper over it. The frontend can optionally flag them; the
// backend just returns the honest number.

async function fetchProductSalesData({ from_date, to_date, group_by = 'company', entity_ids = [] }) {
  if (!from_date || !to_date) {
    const err = new Error('from_date and to_date are required');
    err.status = 400;
    throw err;
  }

  if (!['company', 'salesman'].includes(group_by)) {
    const err = new Error('group_by must be either company or salesman');
    err.status = 400;
    throw err;
  }

  const groupIdExpr = group_by === 'company' ? 'co.id' : 'e_sm.id';
  const groupNameExpr = group_by === 'company' ? 'co.name' : 'e_sm.name';
  const filterExpr = group_by === 'company' ? 'co.id' : 'e_sm.id';

  const params = [from_date, to_date];
  let sql = `
    SELECT
      ${groupIdExpr}                                             AS group_id,
      ${groupNameExpr}                                           AS group_name,

      /* Net Revenue = billed total, net of recovery discount and returns.
         Matches the Sale Summary report's "Net" column (see fetchSaleSummaryData) —
         an accrual view, independent of whether cash has actually been
         collected yet. This is what the header comment always specified;
         it must stay accrual-basis so it lines up with COGS below, which
         is also accrual (costs every unit that left the shelf, not just
         units that have been paid for). Mixing a cash-collected revenue
         figure with accrual COGS understates profit for any company with
         outstanding receivables — do not swap this back to
         si.recovered_amount. */
      SUM(
        si.total - si.recovery_discount - COALESCE(ret.ret_amt, 0)
      )                                                          AS revenue,

      /* COGS: frozen snapshot × units ultimately kept off the shelf
         (paid + bonus − returned). Lines with NULL snapshot contribute 0
         — see report header comment. */
      SUM(
        (COALESCE(si.qty, 0) + COALESCE(si.bonus, 0) - COALESCE(si.returned_qty, 0))
        * COALESCE(si.purchase_rate_snapshot, 0)
      )                                                          AS cogs,

      /* Diagnostic: number of underlying lines with a missing cost
         basis, surfaced so the UI can flag "COGS partially unknown". */
      SUM(CASE WHEN si.purchase_rate_snapshot IS NULL THEN 1 ELSE 0 END) AS missing_cost_lines
    FROM sale_items si
    JOIN sales      s    ON s.id = si.sale_id
    JOIN products   p    ON p.id = si.product_id
    LEFT JOIN companies co ON co.id = p.company_id
    LEFT JOIN employees e_sm ON e_sm.id = s.salesman_id
    LEFT JOIN (
      SELECT sale_item_id, SUM(COALESCE(return_amount, 0)) AS ret_amt
        FROM return_items
       GROUP BY sale_item_id
    ) ret ON ret.sale_item_id = si.id
    WHERE s.date BETWEEN ? AND ?
  `;
  if (entity_ids.length) {
    sql += ` AND ${filterExpr} IN (${entity_ids.map(() => '?').join(',')})`;
    params.push(...entity_ids);
  }
  sql += `
    GROUP BY group_id, group_name
    /* Hide zero-activity products per spec. A row survives if any of
       revenue / cogs / gross-profit is non-trivially non-zero. */
    HAVING ABS(revenue) > 0.005
        OR ABS(cogs) > 0.005
        OR ABS(revenue - cogs) > 0.005
    ORDER BY group_name IS NULL, group_name ASC
  `;
  const [rows] = await db.query(sql, params);

  const money2 = (n) => Math.round(parseFloat(n || 0) * 100) / 100;

  return rows.map(r => {
    const revenue       = money2(r.revenue);
    const cogs          = money2(r.cogs);
    const gross_profit  = money2(revenue - cogs);
    return {
      group_id:           r.group_id,
      group_name:         r.group_name || '—',
      revenue,
      cogs,
      gross_profit,
      missing_cost_lines: parseInt(r.missing_cost_lines, 10) || 0,
    };
  });
}

// The Reports screen calls /profit-report; /product-sales is the older name.
router.get(['/product-sales', '/profit-report'], auth, async (req, res) => {
  try {
    const { from_date, to_date, group_by, entity_ids } = req.query;
    checkDateRange(req.query, { required: true });
    const groupBy = group_by || 'company';
    const rows = await fetchProductSalesData({
      from_date,
      to_date,
      group_by: groupBy,
      entity_ids: parseCsvIds(entity_ids, groupBy === 'company' ? 'company' : 'numeric'),
    });
    res.json({ rows });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message });
  }
});

router.get(['/product-sales/pdf', '/profit-report/pdf'], auth, async (req, res) => {
  try {
    const { from_date, to_date, group_by, entity_ids } = req.query;
    checkDateRange(req.query, { required: true });
    const groupBy = group_by || 'company';
    const ids = parseCsvIds(entity_ids, groupBy === 'company' ? 'company' : 'numeric');
    const rows = await fetchProductSalesData({
      from_date,
      to_date,
      group_by: groupBy,
      entity_ids: ids,
    });
    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');
    let selectedLabel = 'All';
    if (ids.length) {
      if (groupBy === 'company') {
        const [rowsLabel] = await db.query(
          `SELECT name FROM companies WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY name ASC`,
          ids,
        );
        selectedLabel = rowsLabel.map(r => r.name).filter(Boolean).join(', ') || 'Selected';
      } else {
        const [rowsLabel] = await db.query(
          `SELECT name FROM employees WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY name ASC`,
          ids,
        );
        selectedLabel = rowsLabel.map(r => r.name).filter(Boolean).join(', ') || 'Selected';
      }
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="profit-report.pdf"');
    generateProductSalesPDF(res, {
      rows,
      from_date,
      to_date,
      groupBy,
      selectedLabel,
      company,
    });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message });
  }
});

// ─── generateProductSalesPDF ───────────────────────────────────────────────
//
// Mirrors generateSalesReportPDF's structure: same header + filter box,
// same buildPdfColumns / TABLE_* typography, same TOTAL row layout.
//
// Column widths tuned so:
//   - Product Name is the flex column (widest, most needed for scanning).
//   - Pack is narrow (short strings, rare to overflow).
//   - Money columns get slightly more room than qty columns because they
//     can hit 6+ digits with a decimal.
function generateProductSalesPDF(res, { rows, from_date, to_date, groupBy, selectedLabel, company }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName = company?.name || 'Medivance';
  const left = 40, right = doc.page.width - 40, contentWidth = right - left;
  const footerOpts  = { left, right, contentWidth, companyName };

  let y = drawReportHeader(doc, {
    company, title: 'PROFIT REPORT',
    subtitle: 'Revenue, COGS & Gross Profit',
    left, right, contentWidth,
  });

  y = drawFilterBox(doc, {
    left, contentWidth, y,
    filters: [
      `Period: ${from_date}  to  ${to_date}`,
      `Grouped By: ${groupBy === 'company' ? 'Company' : 'Salesman'}`,
      `Selection: ${selectedLabel}`,
    ],
  });

  const cols = buildPdfColumns(left, contentWidth, [
    { label: 'Sr',           w: 20 },
    { label: groupBy === 'company' ? 'Company' : 'Salesman', w: 'flex' },
    { label: 'Revenue',      w: 90, align: 'right' },
    { label: 'COGS',         w: 90, align: 'right' },
    { label: 'Gross Profit', w: 96, align: 'right' },
  ]);

  const pageBottom = getPdfContentBottom(doc);

  function drawHdr(yy) {
    doc.moveTo(left, yy).lineTo(right, yy).lineWidth(1).strokeColor('#000').stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    cols.forEach(c =>
      doc.text(c.label, c.x + 2, yy + TABLE_TOP_PAD, { width: c.w - 4, align: c.align, lineBreak: false })
    );
    doc.moveTo(left, yy + TABLE_HDR_H).lineTo(right, yy + TABLE_HDR_H).stroke();
    return yy + TABLE_HDR_H;
  }

  y = drawHdr(y);
  const totals = { revenue: 0, cogs: 0, gross_profit: 0 };

  rows.forEach((row, i) => {
    totals.revenue      += row.revenue;
    totals.cogs         += row.cogs;
    totals.gross_profit += row.gross_profit;

    const srStr        = String(i + 1);
    const nameStr      = row.group_name || '\u2014';
    const revStr       = row.revenue.toFixed(2);
    const cogsStr      = row.cogs.toFixed(2);
    const gpStr        = row.gross_profit.toFixed(2);

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    const rowH = measureRowHeight(doc, [
      { text: srStr,     width: cols[0].w - 4 },
      { text: nameStr,   width: cols[1].w - 4 },
      { text: revStr,    width: cols[2].w - 4 },
      { text: cogsStr,   width: cols[3].w - 4 },
      { text: gpStr,     width: cols[4].w - 4 },
    ], TABLE_MIN_ROW);

    if (y + rowH > pageBottom) { doc.addPage(); y = doc.page.margins.top; y = drawHdr(y); }

    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    doc.text(srStr,     cols[0].x + 2, y + TABLE_TOP_PAD, { width: cols[0].w - 4, lineBreak: false });
    doc.text(nameStr,   cols[1].x + 2, y + TABLE_TOP_PAD, { width: cols[1].w - 4 }); // wraps freely
    doc.text(revStr,    cols[2].x + 2, y + TABLE_TOP_PAD, { width: cols[2].w - 4, align: 'right', lineBreak: false });
    doc.text(cogsStr,   cols[3].x + 2, y + TABLE_TOP_PAD, { width: cols[3].w - 4, align: 'right', lineBreak: false });
    doc.text(gpStr,     cols[4].x + 2, y + TABLE_TOP_PAD, { width: cols[4].w - 4, align: 'right', lineBreak: false });
    y += rowH;
  });

  doc.moveTo(left, y).lineTo(right, y).stroke();
  y += 8;
  y = ensureSpace(doc, y, 24);

  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE);
  doc.text('TOTAL',                          cols[1].x + 2, y, { width: cols[1].w - 4, lineBreak: false });
  doc.text(totals.revenue.toFixed(2),        cols[2].x + 2, y, { width: cols[2].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.cogs.toFixed(2),           cols[3].x + 2, y, { width: cols[3].w - 4, align: 'right', lineBreak: false });
  doc.text(totals.gross_profit.toFixed(2),   cols[4].x + 2, y, { width: cols[4].w - 4, align: 'right', lineBreak: false });

  stampPdfFootersOnAllPages(doc, footerOpts);
  doc.flushPages();
  doc.end();
}


// ─── Profit & Loss ─────────────────────────────────────────────────────────
//
// The whole company's statement for a From – To range. Every rule and
// formula lives in utils/profitLoss.js (one place, shared by the screen, the
// details and the PDF):
//
//   GET /profit-loss                     the statement and its checks
//   GET /profit-loss/details?kind=invoices[&only=missing_cost|line_tax|late]
//   GET /profit-loss/details?kind=expenses&type_id=<id|none>
//   GET /profit-loss/pdf
//   GET /profit-loss/segments?group_by=company|salesman[&entity_ids=…]
//                                        gross profit by company / salesman
//   GET /profit-loss/segments/pdf

router.get('/profit-loss', auth, async (req, res) => {
  try {
    const range = parseProfitLossRange(req.query);
    res.json(await buildProfitLoss(db, range));
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ message: err.status ? err.message : 'The Profit & Loss report could not be produced. Try again.' });
  }
});

router.get('/profit-loss/details', auth, async (req, res) => {
  try {
    const range = parseProfitLossRange(req.query);
    if (req.query.kind === 'invoices') {
      return res.json({ rows: await profitLossInvoices(db, range, req.query.only || null) });
    }
    if (req.query.kind === 'expenses') {
      return res.json({ rows: await profitLossExpenses(db, range, req.query.type_id) });
    }
    res.status(400).json({ message: 'Unknown details kind.' });
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ message: err.status ? err.message : 'The details could not be loaded. Try again.' });
  }
});

router.get('/profit-loss/pdf', auth, async (req, res) => {
  try {
    const range = parseProfitLossRange(req.query);
    const statement = await buildProfitLoss(db, range);
    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="profit-and-loss-${range.from}-to-${range.to}.pdf"`);
    generateProfitLossPDF(res, { statement, company });
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ message: err.status ? err.message : 'The PDF could not be produced. Try again.' });
  }
});

/** The range, grouping and selection of a segments request, checked. */
function parseSegmentsQuery(query) {
  const range = parseProfitLossRange(query);
  const groupBy = query.group_by || 'company';
  if (!['company', 'salesman'].includes(groupBy)) {
    throw Object.assign(new Error('Group by company or salesman.'), { status: 400 });
  }
  return { range, groupBy, ids: parseCsvIds(query.entity_ids, groupBy === 'company' ? 'company' : 'numeric') };
}

router.get('/profit-loss/segments', auth, async (req, res) => {
  try {
    const { range, groupBy, ids } = parseSegmentsQuery(req.query);
    res.json(await profitLossSegments(db, range, groupBy, ids));
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ message: err.status ? err.message : 'The report could not be produced. Try again.' });
  }
});

router.get('/profit-loss/segments/pdf', auth, async (req, res) => {
  try {
    const { range, groupBy, ids } = parseSegmentsQuery(req.query);
    const data = await profitLossSegments(db, range, groupBy, ids);
    const [[company]] = await db.query('SELECT * FROM company_settings WHERE id=1');
    let selectedLabel = 'All';
    if (ids.length) {
      const table = groupBy === 'company' ? 'companies' : 'employees';
      const [named] = await db.query(
        `SELECT name FROM ${table} WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY name ASC`, ids);
      selectedLabel = named.map(r => r.name).filter(Boolean).join(', ') || 'Selected';
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition',
      `attachment; filename="gross-profit-by-${groupBy}-${range.from}-to-${range.to}.pdf"`);
    generateProfitSegmentsPDF(res, { data, selectedLabel, company });
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ message: err.status ? err.message : 'The PDF could not be produced. Try again.' });
  }
});

// ─── generateProfitLossPDF ─────────────────────────────────────────────────
//
// A statement, not a register: Particulars | Amount (PKR) | % of net sales.
// Section headings, indented lines, bold totals with a rule above the
// amount, and the bottom line between a full rule and a double rule.
// Deductions and losses are shown in brackets. Checks that did not pass are
// printed as notes under the statement. Same header, filter box, footer and
// table typography (TABLE_*) as every other report.
function generateProfitLossPDF(res, { statement: st, company }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName = company?.name || 'Medivance';
  const left = 40, right = doc.page.width - 40, contentWidth = right - left;
  const footerOpts  = { left, right, contentWidth, companyName };

  let y = drawReportHeader(doc, {
    company, title: 'PROFIT AND LOSS',
    subtitle: 'Statement of profit or loss',
    left, right, contentWidth,
  });

  y = drawFilterBox(doc, {
    left, contentWidth, y,
    filters: [
      `Period: ${formatDatePKT(st.from_date)}  to  ${formatDatePKT(st.to_date)}`,
      `Invoices: ${st.invoices.toLocaleString('en-US')} (${st.invoice_lines.toLocaleString('en-US')} lines)`,
      `Figures as of: ${formatDateTimePKT(st.generated_at)}`,
    ],
  });

  const cols = buildPdfColumns(left, contentWidth, [
    { label: 'Particulars',     w: 'flex' },
    { label: 'Amount (PKR)',    w: 120, align: 'right' },
    { label: '% of net sales',  w: 84,  align: 'right' },
  ]);
  const amountText = (n, bracket) => {
    const v = Number(n || 0);
    return bracket || v < 0 ? `(${fmtPL(Math.abs(v))})` : fmtPL(v);
  };
  const pctText = (p) => (p === null || p === undefined ? '' : `${p.toFixed(1)}%`);

  const r = st.revenue, c = st.cost_of_sales, pc = st.percent_of_net_sales;
  const rows = [
    { kind: 'head', text: 'REVENUE' },
    { kind: 'item', text: 'Gross sales', amount: r.gross_sales },
    { kind: 'item', text: 'Less: Trade discounts', amount: r.trade_discounts, bracket: true },
    { kind: 'item', text: 'Less: Sales returns', amount: r.sales_returns, bracket: true },
    { kind: 'item', text: 'Less: Discounts allowed on recovery', amount: r.recovery_discounts, bracket: true },
    { kind: 'item', text: 'Less: Sales tax', amount: r.sales_tax, bracket: true },
    { kind: 'total', text: 'NET SALES', amount: r.net_sales, pct: pc.net_sales },
    { kind: 'gap' },
    { kind: 'head', text: 'COST OF SALES' },
    { kind: 'item', text: 'Cost of goods sold', amount: c.goods_sold },
    { kind: 'item', text: 'Cost of bonus (free) units', amount: c.bonus_units },
    { kind: 'item', text: 'Less: Cost of goods returned', amount: c.goods_returned, bracket: true },
    { kind: 'total', text: 'COST OF SALES', amount: c.total, pct: pc.cost_of_sales },
    { kind: 'gap' },
    { kind: 'total', text: 'GROSS PROFIT', amount: st.gross_profit, pct: pc.gross_profit, strong: true },
    { kind: 'gap' },
    { kind: 'head', text: 'OPERATING EXPENSES' },
    ...(st.expenses.lines.length
      ? st.expenses.lines.map(e => ({ kind: 'item', text: e.name, amount: e.amount }))
      : [{ kind: 'item', text: 'No expenses in this period', amount: 0 }]),
    { kind: 'total', text: 'TOTAL OPERATING EXPENSES', amount: st.expenses.total, pct: pc.expenses },
    { kind: 'gap' },
    { kind: 'grand', text: st.net_profit < 0 ? 'NET LOSS' : 'NET PROFIT', amount: st.net_profit, pct: pc.net_profit },
  ];

  const pageBottom = getPdfContentBottom(doc);
  function drawHdr(yy) {
    doc.moveTo(left, yy).lineTo(right, yy).lineWidth(1).strokeColor('#000').stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    cols.forEach(col =>
      doc.text(col.label, col.x + 2, yy + TABLE_TOP_PAD, { width: col.w - 4, align: col.align, lineBreak: false })
    );
    doc.moveTo(left, yy + TABLE_HDR_H).lineTo(right, yy + TABLE_HDR_H).stroke();
    return yy + TABLE_HDR_H + 4;
  }
  y = drawHdr(y);

  rows.forEach(row => {
    if (row.kind === 'gap') { y += 6; return; }
    const bold = row.kind !== 'item';
    const indent = row.kind === 'item' ? 14 : 0;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(TABLE_FONT_SIZE);
    const rowH = measureRowHeight(doc, [{ text: row.text, width: cols[0].w - 4 - indent }], TABLE_MIN_ROW);
    if (y + rowH + 6 > pageBottom) { doc.addPage(); y = drawHdr(doc.page.margins.top); }

    if (row.kind === 'total') {
      doc.moveTo(cols[1].x + 8, y).lineTo(right, y).lineWidth(0.5).stroke();
    } else if (row.kind === 'grand') {
      doc.moveTo(left, y).lineTo(right, y).lineWidth(1).stroke();
    }
    doc.fillColor('#000');
    doc.text(row.text, cols[0].x + 2 + indent, y + TABLE_TOP_PAD, { width: cols[0].w - 4 - indent });
    if (row.kind !== 'head') {
      doc.text(amountText(row.amount, row.bracket), cols[1].x + 2, y + TABLE_TOP_PAD,
        { width: cols[1].w - 4, align: 'right', lineBreak: false });
      doc.text(pctText(row.pct), cols[2].x + 2, y + TABLE_TOP_PAD,
        { width: cols[2].w - 4, align: 'right', lineBreak: false });
    }
    y += rowH;
    if (row.kind === 'grand') {
      doc.moveTo(cols[1].x + 8, y).lineTo(right, y).lineWidth(0.5).stroke();
      doc.moveTo(cols[1].x + 8, y + 2).lineTo(right, y + 2).lineWidth(0.5).stroke();
      y += 4;
    }
  });

  // Checks that did not pass, as notes.
  const notes = st.checks.filter(ch => !ch.ok);
  y += 14;
  y = ensureSpace(doc, y, 40);
  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE).fillColor('#000')
    .text(notes.length ? 'Notes' : 'Checks', left, y, { width: contentWidth });
  y = doc.y + 4;
  const noteLines = notes.length
    ? notes.map(ch => `${ch.topic || ch.title}: ${ch.detail}`)
    : ['All checks passed: the figures agree with the Profit Report, Sale Summary and Tax Ledger, every line has a cost and every expense has a type.'];
  noteLines.forEach(text => {
    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    const h = doc.heightOfString(`• ${text}`, { width: contentWidth - 10 });
    y = ensureSpace(doc, y, h + 4);
    doc.text(`• ${text}`, left + 4, y, { width: contentWidth - 10 });
    y = doc.y + 3;
  });

  stampPdfFootersOnAllPages(doc, footerOpts);
  doc.flushPages();
  doc.end();
}

// ─── generateProfitSegmentsPDF ─────────────────────────────────────────────
//
// Gross profit by company or salesman: the Profit & Loss statement's Net
// sales, Cost of sales and Gross profit split into groups. Same header,
// filter box, column table, TABLE_* typography and TOTAL row as the other
// registers. Losses are shown in brackets.
function generateProfitSegmentsPDF(res, { data, selectedLabel, company }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  doc.pipe(res);

  const companyName = company?.name || 'Medivance';
  const left = 40, right = doc.page.width - 40, contentWidth = right - left;
  const footerOpts  = { left, right, contentWidth, companyName };
  const byCompany = data.group_by === 'company';

  let y = drawReportHeader(doc, {
    company, title: 'GROSS PROFIT',
    subtitle: `By ${byCompany ? 'Company' : 'Salesman'}`,
    left, right, contentWidth,
  });

  y = drawFilterBox(doc, {
    left, contentWidth, y,
    filters: [
      `Period: ${formatDatePKT(data.from_date)}  to  ${formatDatePKT(data.to_date)}`,
      `${byCompany ? 'Companies' : 'Salesmen'}: ${selectedLabel}`,
      `Figures as of: ${formatDateTimePKT(data.generated_at)}`,
    ],
  });

  const cols = buildPdfColumns(left, contentWidth, [
    { label: 'Sr',             w: 20 },
    { label: byCompany ? 'Company' : 'Salesman', w: 'flex' },
    { label: 'Invoices',       w: 46, align: 'right' },
    { label: 'Net Sales',      w: 80, align: 'right' },
    { label: 'Cost of Sales',  w: 80, align: 'right' },
    { label: 'Gross Profit',   w: 80, align: 'right' },
    { label: 'Margin',         w: 42, align: 'right' },
    { label: 'Share',          w: 40, align: 'right' },
  ]);
  const money = (n) => (Number(n) < 0 ? `(${fmtPL(Math.abs(Number(n)))})` : fmtPL(n));
  const pct = (p) => (p === null || p === undefined ? '\u2014' : `${p.toFixed(1)}%`);

  const pageBottom = getPdfContentBottom(doc);
  function drawHdr(yy) {
    doc.moveTo(left, yy).lineTo(right, yy).lineWidth(1).strokeColor('#000').stroke();
    doc.font('Helvetica-Bold').fontSize(TABLE_HDR_FONT_SIZE).fillColor('#000');
    cols.forEach(c =>
      doc.text(c.label, c.x + 2, yy + TABLE_TOP_PAD, { width: c.w - 4, align: c.align, lineBreak: false })
    );
    doc.moveTo(left, yy + TABLE_HDR_H).lineTo(right, yy + TABLE_HDR_H).stroke();
    return yy + TABLE_HDR_H;
  }
  const cells = (row, i) => [
    i === null ? '' : String(i + 1),
    i === null ? 'TOTAL' : `${row.group_name}${row.missing_cost_lines ? ' *' : ''}`,
    Number(row.invoices || 0).toLocaleString('en-US'),
    money(row.net_sales), money(row.cost_of_sales), money(row.gross_profit),
    pct(row.margin_pct), pct(row.share_pct),
  ];

  y = drawHdr(y);
  data.rows.forEach((row, i) => {
    const texts = cells(row, i);
    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE);
    const rowH = measureRowHeight(doc, texts.map((t, k) => ({ text: t, width: cols[k].w - 4 })), TABLE_MIN_ROW);
    if (y + rowH > pageBottom) { doc.addPage(); y = doc.page.margins.top; y = drawHdr(y); }
    doc.font('Helvetica').fontSize(TABLE_FONT_SIZE).fillColor('#000');
    texts.forEach((t, k) => doc.text(t, cols[k].x + 2, y + TABLE_TOP_PAD,
      k === 1 ? { width: cols[k].w - 4 } : { width: cols[k].w - 4, align: cols[k].align, lineBreak: false }));
    y += rowH;
  });

  doc.moveTo(left, y).lineTo(right, y).stroke();
  y += 8;
  y = ensureSpace(doc, y, 24);
  doc.font('Helvetica-Bold').fontSize(TABLE_FONT_SIZE).fillColor('#000');
  cells(data.totals, null).forEach((t, k) => {
    if (k === 0) return;
    doc.text(t, cols[k].x + 2, y, { width: cols[k].w - 4, align: cols[k].align, lineBreak: false });
  });
  y += 22;

  const notes = [
    'Net Sales, Cost of Sales and Gross Profit are worked out exactly as in the Profit & Loss statement; operating expenses are not shared out, so this report stops at gross profit.',
    'Margin = gross profit as a % of the row\'s net sales. Share = the row\'s net sales as a % of the whole company\'s net sales for the period.',
  ];
  if (data.totals.missing_cost_lines) {
    notes.push(`* ${data.totals.missing_cost_lines} invoice line(s) have no recorded cost, so their cost counts as 0 and gross profit is overstated for those rows.`);
  }
  notes.forEach(text => {
    doc.font('Helvetica').fontSize(7.5);
    const h = doc.heightOfString(text, { width: contentWidth });
    y = ensureSpace(doc, y, h + 4);
    doc.fillColor('#333').text(text, left, y, { width: contentWidth });
    y = doc.y + 3;
  });

  stampPdfFootersOnAllPages(doc, footerOpts);
  doc.flushPages();
  doc.end();
}


module.exports = router;
