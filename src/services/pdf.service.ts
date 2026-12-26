import PDFDocument from "pdfkit";
import type { Response } from "express";
import { APP_NAME, APP_DESCRIPTION } from "../config/app-info.js";
import type { IPayroll } from "../models/payroll.model.js";
import { getOrCreateCompanySettings } from "./settings.service.js";

export interface PayslipEmployeeInfo {
  employeeCode: string;
  fullName: string;
  designation: string;
  departmentId?: { name?: string } | unknown;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export async function streamPayslipPdf(
  res: Response,
  payroll: IPayroll,
  employee: PayslipEmployeeInfo
) {
  const settings = await getOrCreateCompanySettings();
  const monthName = MONTH_NAMES[payroll.month - 1] ?? String(payroll.month);
  const currency = settings.currency || "USD";
  const fmt = (amount: number) => `${currency} ${amount.toFixed(2)}`;

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="payslip-${employee.employeeCode}-${payroll.year}-${String(payroll.month).padStart(2, "0")}.pdf"`
  );

  const doc = new PDFDocument({ size: "A4", margin: 48 });
  doc.pipe(res);

  // Header Banner
  doc.rect(0, 0, doc.page.width, 95).fill("#0F294A");
  doc
    .fillColor("#FFFFFF")
    .fontSize(20)
    .font("Helvetica-Bold")
    .text(settings.companyName || APP_NAME, 48, 28);
  doc
    .fontSize(10)
    .font("Helvetica")
    .text(settings.location?.address ?? "", 48, 54);
  doc
    .fontSize(13)
    .font("Helvetica-Bold")
    .text(`PAYSLIP — ${monthName.toUpperCase()} ${payroll.year}`, 350, 36, {
      align: "right",
      width: 195,
    });

  doc.moveDown(3);
  doc.fillColor("#0F172A");

  // Employee Details Box
  const deptName =
    employee.departmentId &&
    typeof employee.departmentId === "object" &&
    "name" in employee.departmentId
      ? String((employee.departmentId as { name?: string }).name ?? "N/A")
      : "N/A";

  const infoTop = 115;
  doc.fontSize(10).font("Helvetica-Bold").text("Employee Details", 48, infoTop);
  doc
    .moveTo(48, infoTop + 14)
    .lineTo(547, infoTop + 14)
    .strokeColor("#CBD5E1")
    .stroke();

  doc.font("Helvetica").fontSize(9.5);
  doc.text(`Employee Name: ${employee.fullName}`, 48, infoTop + 22);
  doc.text(`Employee ID: ${employee.employeeCode}`, 310, infoTop + 22);
  doc.text(`Designation: ${employee.designation}`, 48, infoTop + 38);
  doc.text(`Department: ${deptName}`, 310, infoTop + 38);
  doc.text(
    `Calculation Method: ${payroll.calculationMethod === "PRESENT_DAY" ? "Present-Day Based" : "Late Deduction Based"}`,
    48,
    infoTop + 54
  );
  doc.text(
    `Payment Status: ${payroll.paymentStatus} (${payroll.approvalStatus})`,
    310,
    infoTop + 54
  );

  // Attendance Summary
  const attTop = infoTop + 82;
  doc.fontSize(10).font("Helvetica-Bold").text("Attendance Summary", 48, attTop);
  doc
    .moveTo(48, attTop + 14)
    .lineTo(547, attTop + 14)
    .strokeColor("#CBD5E1")
    .stroke();

  const a = payroll.attendanceSummary;
  doc.font("Helvetica").fontSize(9.5);
  doc.text(
    `Working Days: ${a.workingDays} | Present: ${a.presentDays} | Half-Day: ${a.halfDays} | Absent: ${a.absentDays}`,
    48,
    attTop + 22
  );
  doc.text(
    `Paid Leave: ${a.paidLeaveDays} | Holidays: ${a.holidayDays} | Payable Days: ${a.payableDays} | Late Count: ${a.lateCount}`,
    48,
    attTop + 38
  );

  // Earnings & Deductions Table
  const tableTop = attTop + 68;
  doc.rect(48, tableTop, 240, 22).fill("#EFF6FF");
  doc.rect(307, tableTop, 240, 22).fill("#FEF2F2");

  doc.fillColor("#0F294A").font("Helvetica-Bold").fontSize(10);
  doc.text("EARNINGS", 56, tableTop + 6);
  doc.fillColor("#991B1B").text("DEDUCTIONS", 315, tableTop + 6);

  doc.fillColor("#0F172A").font("Helvetica").fontSize(9.5);
  let eY = tableTop + 30;
  const earningRows: Array<[string, number]> = [
    ["Attendance / Base Salary", payroll.earnings.attendanceSalary],
    [
      `Overtime (${payroll.earnings.overtimeHours} hrs)`,
      payroll.earnings.overtimePay,
    ],
    ...payroll.salarySnapshot.allowancesBreakdown.map(
      (item): [string, number] => [item.title, item.amount]
    ),
    ...payroll.bonuses.map((item): [string, number] => [
      `Bonus: ${item.title}`,
      item.amount,
    ]),
  ];

  for (const [label, amt] of earningRows) {
    doc.text(label, 56, eY, { width: 150 });
    doc.text(fmt(amt), 208, eY, { width: 72, align: "right" });
    eY += 16;
  }

  let dY = tableTop + 30;
  const deductionRows: Array<[string, number]> = [
    ["Late Deductions", payroll.deductions.lateDeductions],
    ["Absence Deductions", payroll.deductions.absenceDeductions],
    ...payroll.salarySnapshot.fixedDeductionsBreakdown.map(
      (item): [string, number] => [item.title, item.amount]
    ),
    ...payroll.otherDeductions.map((item): [string, number] => [
      item.title,
      item.amount,
    ]),
  ];

  for (const [label, amt] of deductionRows) {
    doc.text(label, 315, dY, { width: 150 });
    doc.text(fmt(amt), 467, dY, { width: 72, align: "right" });
    dY += 16;
  }

  const totalsY = Math.max(eY, dY) + 12;
  doc
    .moveTo(48, totalsY)
    .lineTo(547, totalsY)
    .strokeColor("#CBD5E1")
    .stroke();

  doc.font("Helvetica-Bold").fontSize(10);
  doc.text("Gross Earnings", 56, totalsY + 10);
  doc.text(fmt(payroll.earnings.grossEarnings), 208, totalsY + 10, {
    width: 72,
    align: "right",
  });

  doc.text("Total Deductions", 315, totalsY + 10);
  doc.text(fmt(payroll.deductions.totalDeductions), 467, totalsY + 10, {
    width: 72,
    align: "right",
  });

  // Net Salary Box
  const netY = totalsY + 42;
  doc.rect(48, netY, 499, 36).fill("#0F294A");
  doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(12);
  doc.text("NET PAYABLE SALARY", 64, netY + 11);
  doc.text(fmt(payroll.netSalary), 340, netY + 11, {
    width: 190,
    align: "right",
  });

  doc
    .fillColor("#64748B")
    .font("Helvetica")
    .fontSize(8)
    .text(
      `Generated electronically by ${APP_NAME} ${APP_DESCRIPTION} on ${new Date().toISOString().slice(0, 10)}.`,
      48,
      netY + 54,
      { align: "center", width: 499 }
    );

  doc.end();
}

export interface IdCardEmployeeInfo {
  employeeCode: string;
  fullName: string;
  designation: string;
  biometricId?: string;
  profilePhoto?: string;
  joiningDate?: Date | string;
  employmentStatus?: string;
  departmentId?: unknown;
}

const MAX_PHOTO_BYTES = 2_500_000;

async function loadProfilePhotoBuffer(photo?: string): Promise<Buffer | null> {
  if (!photo) return null;
  try {
    if (photo.startsWith("data:image/")) {
      const match = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(photo);
      if (!match?.[1]) return null;
      const buffer = Buffer.from(match[1], "base64");
      return buffer.length > 0 && buffer.length <= MAX_PHOTO_BYTES ? buffer : null;
    }
    if (/^https?:\/\//i.test(photo)) {
      const res = await fetch(photo, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return null;
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.startsWith("image/") || contentType.includes("svg")) return null;
      const arrayBuffer = await res.arrayBuffer();
      if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_PHOTO_BYTES) {
        return null;
      }
      return Buffer.from(arrayBuffer);
    }
  } catch {
    return null;
  }
  return null;
}

function initialsFromName(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "ID";
  const first = parts[0]![0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]![0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

export async function streamIdCardPdf(res: Response, employee: IdCardEmployeeInfo) {
  const settings = await getOrCreateCompanySettings();
  const photoBuffer = await loadProfilePhotoBuffer(employee.profilePhoto);

  const deptName =
    employee.departmentId &&
    typeof employee.departmentId === "object" &&
    "name" in employee.departmentId
      ? String((employee.departmentId as { name?: string }).name ?? "—")
      : "—";

  const joiningDate = employee.joiningDate
    ? new Date(employee.joiningDate).toISOString().slice(0, 10)
    : "—";
  const status = (employee.employmentStatus ?? "ACTIVE").replace(/_/g, " ");
  const safeCode = employee.employeeCode.replace(/[^A-Za-z0-9_-]/g, "-");

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="id-card-${safeCode}.pdf"`
  );

  const doc = new PDFDocument({ size: "A4", margin: 0 });
  doc.pipe(res);

  const pageWidth = doc.page.width;
  const cardWidth = 420;
  const cardHeight = 266;
  const x = (pageWidth - cardWidth) / 2;
  const y = 150;

  // Page heading
  doc
    .fillColor("#64748B")
    .font("Helvetica-Bold")
    .fontSize(10)
    .text("EMPLOYEE IDENTITY CARD", 0, 92, {
      align: "center",
      characterSpacing: 1.5,
      width: pageWidth,
    });

  // Card shell
  doc
    .roundedRect(x, y, cardWidth, cardHeight, 14)
    .fill("#0F294A");

  // Header band content
  doc
    .fillColor("#FFFFFF")
    .font("Helvetica-Bold")
    .fontSize(12)
    .text(settings.companyName || APP_NAME, x + 22, y + 18, {
      width: 250,
      ellipsis: true,
      lineBreak: false,
    });
  doc
    .fillColor("#BFDBFE")
    .font("Helvetica")
    .fontSize(7)
    .text("OFFICIAL EMPLOYEE ID", x + 270, y + 23, {
      width: 128,
      align: "right",
      characterSpacing: 1,
    });

  // Card inner panel
  const panelX = x + 10;
  const panelY = y + 52;
  const panelW = cardWidth - 20;
  const panelH = cardHeight - 62;
  doc.roundedRect(panelX, panelY, panelW, panelH, 9).fill("#FFFFFF");

  // Photo / initials placeholder
  const photoX = panelX + 18;
  const photoY = panelY + 18;
  const photoSize = 92;
  doc
    .roundedRect(photoX, photoY, photoSize, photoSize, 8)
    .fill("#E2E8F0");

  let photoDrawn = false;
  if (photoBuffer) {
    try {
      doc.save();
      doc.roundedRect(photoX, photoY, photoSize, photoSize, 8).clip();
      doc.image(photoBuffer, photoX, photoY, {
        fit: [photoSize, photoSize],
        align: "center",
        valign: "center",
      });
      doc.restore();
      photoDrawn = true;
    } catch {
      try {
        doc.restore();
      } catch {
        // ignore restore errors
      }
    }
  }

  doc
    .roundedRect(photoX, photoY, photoSize, photoSize, 8)
    .lineWidth(1)
    .strokeColor("#CBD5E1")
    .stroke();

  if (!photoDrawn) {
    doc
      .fillColor("#0F294A")
      .font("Helvetica-Bold")
      .fontSize(28)
      .text(initialsFromName(employee.fullName), photoX, photoY + 31, {
        width: photoSize,
        align: "center",
      });
  }

  // Person details
  const infoX = photoX + photoSize + 18;
  const infoW = panelX + panelW - infoX - 18;
  doc
    .fillColor("#0F172A")
    .font("Helvetica-Bold")
    .fontSize(15)
    .text(employee.fullName, infoX, photoY + 2, {
      width: infoW,
      height: 38,
      ellipsis: true,
    });
  doc
    .fillColor("#1D4ED8")
    .font("Helvetica")
    .fontSize(9.5)
    .text(employee.designation, infoX, photoY + 40, {
      width: infoW,
      ellipsis: true,
      lineBreak: false,
    });
  doc
    .fillColor("#64748B")
    .fontSize(8.5)
    .text(deptName, infoX, photoY + 54, {
      width: infoW,
      ellipsis: true,
      lineBreak: false,
    });

  doc
    .moveTo(infoX, photoY + 71)
    .lineTo(infoX + infoW, photoY + 71)
    .lineWidth(0.75)
    .strokeColor("#E2E8F0")
    .stroke();

  const fieldValueSize = 9.5;
  const labelColor = "#94A3B8";
  const valueColor = "#0F172A";

  const drawField = (
    label: string,
    value: string,
    fx: number,
    fy: number,
    fw: number
  ) => {
    doc
      .fillColor(labelColor)
      .font("Helvetica")
      .fontSize(6.5)
      .text(label.toUpperCase(), fx, fy, {
        width: fw,
        characterSpacing: 0.6,
        lineBreak: false,
      });
    doc
      .fillColor(valueColor)
      .font("Helvetica-Bold")
      .fontSize(fieldValueSize)
      .text(value || "—", fx, fy + 10, {
        width: fw,
        ellipsis: true,
        lineBreak: false,
      });
  };

  drawField("Employee ID", employee.employeeCode, infoX, photoY + 80, 78);
  drawField(
    "Biometric ID",
    employee.biometricId ?? "Not assigned",
    infoX + 88,
    photoY + 80,
    infoW - 88
  );
  const row2Y = photoY + 112;
  drawField("Joined", joiningDate, infoX, row2Y, 78);
  drawField(
    "Status",
    status.charAt(0) + status.slice(1).toLowerCase(),
    infoX + 88,
    row2Y,
    infoW - 88
  );

  // Card footer strip
  const footerY = panelY + panelH - 24;
  doc
    .moveTo(panelX + 18, footerY)
    .lineTo(panelX + panelW - 18, footerY)
    .lineWidth(0.75)
    .strokeColor("#E2E8F0")
    .stroke();
  doc
    .fillColor("#64748B")
    .font("Helvetica")
    .fontSize(7)
    .text(
      `This card is property of ${settings.companyName || APP_NAME} and is valid only while employed.`,
      panelX + 18,
      footerY + 7,
      { width: panelW - 36, lineBreak: false, ellipsis: true }
    );

  // Verification note under the card
  doc
    .fillColor("#64748B")
    .font("Helvetica")
    .fontSize(8.5)
    .text(
      `Issued to ${employee.fullName} (${employee.employeeCode}) on ${new Date().toISOString().slice(0, 10)}.`,
      0,
      y + cardHeight + 26,
      { align: "center", width: pageWidth }
    );

  doc.end();
}
