/**
 * @OnlyCurrentDoc  ← ขอสิทธิ์เฉพาะชีตที่ผูกสคริปต์นี้ ไม่ใช่ทุกชีตใน Drive
 *
 * ระบบส่งข้อความถึงอาจารย์แบบไม่ระบุชื่อ + คำถามที่พบบ่อย (ภาคผนวก E)
 * วิธีติดตั้งอยู่ใน build/feedback/README.md
 *
 * Google Sheet ที่ผูกสคริปต์นี้ มีชีต "ข้อความ" (สร้างด้วย setup()):
 *   A เวลา | B ประเภท | C บท | D ข้อความจากนิสิต | E คำตอบของอาจารย์ | F แสดงใน FAQ (☑) | G คำถามที่แสดงใน FAQ (เว้นว่าง = ใช้ D)
 *
 * doPost  ← หน้าเว็บส่งข้อความใหม่ (เพิ่มแถวท้ายชีต)
 * doGet   → หน้าเว็บดึงรายการ FAQ (เฉพาะแถวที่ติ๊ก F และมีคำตอบใน E)
 *
 * ไม่ระบุตัวตน: deploy แบบ Execute as "Me" + Who has access "Anyone"
 * Apps Script จึงไม่รู้ว่าใครส่ง (ไม่มีอีเมล ไม่มี IP) · ห้ามเพิ่ม Session.getActiveUser() ในไฟล์นี้
 */

var SHEET = "ข้อความ";
var NOTIFY = true;          // true = ส่งอีเมลแจ้งเจ้าของสคริปต์ทุกครั้งที่มีข้อความใหม่
var MAX_LEN = 2000;         // ความยาวข้อความสูงสุด (ตัวอักษร)
var MAX_PER_10MIN = 40;     // กันสแปม: รับรวมทั้งระบบไม่เกินกี่ข้อความต่อ 10 นาที
var TYPES = ["คำถามเนื้อหา", "ข้อคิดเห็น/ข้อเสนอแนะ", "แจ้งจุดผิดในเว็บ", "อื่น ๆ"];
var HEAD = ["เวลา", "ประเภท", "บท", "ข้อความจากนิสิต", "คำตอบของอาจารย์", "แสดงใน FAQ", "คำถามที่แสดงใน FAQ (เว้นว่าง = ใช้ข้อความจากนิสิต)"];

/** รันครั้งแรกครั้งเดียว: สร้างชีต หัวตาราง และช่องติ๊ก */
function setup() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight("bold").setBackground("#e8effb");
  sh.setFrozenRows(1);
  sh.setColumnWidth(1, 140); sh.setColumnWidth(2, 150); sh.setColumnWidth(3, 90);
  sh.setColumnWidth(4, 420); sh.setColumnWidth(5, 420); sh.setColumnWidth(6, 90); sh.setColumnWidth(7, 300);
  sh.getRange("D:E").setWrap(true);
  sh.getRange("G:G").setWrap(true);
  // ช่องติ๊ก F ใส่ทีละแถวตอนมีข้อความใหม่ (ถ้าใส่ทั้งคอลัมน์ล่วงหน้า ค่า FALSE จะทำให้ appendRow ไปต่อท้ายแถว 1000)
  Logger.log("พร้อมใช้: ชีต \"%s\" — ต่อไป Deploy → New deployment → Web app", SHEET);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function clean_(s, n) {
  return String(s || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, n);
}

/** หน้าเว็บส่งข้อความ: POST type, chapter, msg, website (ช่องดักบอต ต้องว่าง) */
function doPost(e) {
  var p = (e && e.parameter) || {};
  if (p.website) return json_({ ok: true });                 // บอตกรอกช่องที่คนมองไม่เห็น → ทำเหมือนสำเร็จแต่ไม่บันทึก
  var msg = clean_(p.msg, MAX_LEN);
  if (msg.length < 3) return json_({ ok: false, error: "ข้อความสั้นเกินไป" });
  var type = TYPES.indexOf(p.type) >= 0 ? p.type : "อื่น ๆ";
  var chapter = clean_(p.chapter, 30) || "ไม่ระบุ";
  if (/^[=+\-@]/.test(msg)) msg = "'" + msg;                 // กันสูตรใน Google Sheets

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ ok: false, error: "ระบบไม่ว่าง ลองใหม่อีกครั้ง" });
  try {
    var cache = CacheService.getScriptCache();
    var slot = "n" + Math.floor(Date.now() / 600000);
    var n = Number(cache.get(slot) || 0);
    if (n >= MAX_PER_10MIN) return json_({ ok: false, error: "ตอนนี้มีข้อความเข้ามามาก ลองใหม่ในอีกสักครู่" });
    cache.put(slot, String(n + 1), 700);

    var sh = SpreadsheetApp.getActive().getSheetByName(SHEET);
    sh.appendRow([new Date(), type, chapter, msg, "", false, ""]);
    sh.getRange(sh.getLastRow(), 6).insertCheckboxes();
  } finally {
    lock.releaseLock();
  }

  if (NOTIFY) {
    try {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(),   // = อีเมลเจ้าของสคริปต์ (อาจารย์) ไม่ใช่ของนิสิต
        "[Digital Literacy] ข้อความใหม่: " + type + " · " + chapter,
        msg + "\n\n— ตอบ/ติ๊กแสดงใน FAQ ได้ที่ " + SpreadsheetApp.getActive().getUrl());
    } catch (err) { /* โควตาอีเมลหมด ไม่เป็นไร ข้อความบันทึกแล้ว */ }
  }
  return json_({ ok: true });
}

/** หน้าเว็บดึง FAQ: GET ?action=faq → { ok, items:[{type, chapter, q, a, date}] } ใหม่สุดก่อน */
function doGet(e) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get("faq");
  if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);

  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET);
  var last = sh.getLastRow();
  var rows = last > 1 ? sh.getRange(2, 1, last - 1, HEAD.length).getValues() : [];
  var items = [];
  rows.forEach(function (r) {
    var answer = String(r[4] || "").trim();
    if (r[5] !== true || !answer) return;
    var date = r[0] instanceof Date ? Utilities.formatDate(r[0], "Asia/Bangkok", "yyyy-MM-dd") : "";
    items.push({ type: r[1], chapter: r[2], q: String(r[6] || "").trim() || String(r[3]).replace(/^'/, ""), a: answer, date: date });
  });
  items.reverse();
  var out = JSON.stringify({ ok: true, items: items });
  cache.put("faq", out, 60);   // ติ๊ก/แก้คำตอบแล้ว หน้าเว็บเห็นภายใน 1 นาที
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}
