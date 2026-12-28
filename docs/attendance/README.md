# December 1–5, 2026 Project Attendance

`attendance-summary-2026-12-01_to_2026-12-05.csv` is the daily attendance summary for all **36 seeded employees** from **Tuesday, December 1, 2026 through Saturday, December 5, 2026** (180 rows: 36 employees × 5 days). All times are Asia/Kolkata (IST).

The same dataset is created by `npm run seed` (`src/seeds/attendance-dec-2026.ts`) so local and demo databases show matching attendance records for these dates.

## Schedule used

| Day | Regular staff (default shift) | Designers (Designer Shift) |
| --- | --- | --- |
| Tue Dec 1 – Fri Dec 4 | 10:00–18:00 (checked 09:58–18:02) | 11:00–19:00 (checked 10:58–19:02) |
| Sat Dec 5 (Saturday duty) | 10:00–16:00 (checked 09:58–16:02) | 11:00–17:00 (checked 10:58–17:02) |

Saturday staff are expected to work 6–7 hours; the 7-hour standard means no overtime is generated inside that band.

### Recorded exceptions

- **AP-1004 — Amit (Khaka & Sketch Studio), Wed Dec 2:** checked in at 10:35, 35 minutes late (`lateMinutes = 35`), worked 447 minutes (7.45 hours).
- **AP-1008 — Sajahan (Khaka & Sketch Studio), Sat Dec 5:** worked 10:00–15:30 (330 minutes, 5.50 hours), under the 6-hour Saturday minimum, so marked late (`isLate = true`, `lateMinutes = 30`) with 30 minutes early departure. Status remains `PRESENT` because the day exceeds the 240-minute half-day threshold.

All other rows are on-time `PRESENT` days with 484 worked minutes on weekdays and 364 worked minutes on Saturday, and no overtime.

## Columns

| Column | Meaning |
| --- | --- |
| `employeeCode` | Employee code (`AP-1001`–`AP-1036`) |
| `employeeName` | Staff name |
| `department` | Department name |
| `designation` | Job title / role |
| `date` | Attendance date (`YYYY-MM-DD`) |
| `day` | Three-letter weekday |
| `shiftName` | Assigned shift name |
| `shiftStart`, `shiftEnd` | Shift wall-clock bounds (`HH:mm`) |
| `checkIn`, `checkOut` | Actual punch times in Asia/Kolkata (`HH:mm`) |
| `workedMinutes` | Total worked minutes |
| `workedHours` | Worked hours (2 decimal places) |
| `status` | Attendance status (`PRESENT` for all rows) |
| `isLate` | Whether the day is flagged late (`true`/`false`) |
| `lateMinutes` | Minutes late (arrival lateness or Saturday shortfall) |
| `earlyDepartureMinutes` | Minutes before shift/Saturday duty end |
| `overtimeMinutes` | Approved-eligible overtime minutes (0 for this range) |

## Related files

- Seed logic: `src/seeds/attendance-dec-2026.ts` and `src/seeds/seed.ts`
- CSV formatter: `src/utils/attendance-csv.ts`
- Tests: `tests/attendance-summary.test.ts`
- Client download copy: `client/public/reports/attendance-summary-2026-12-01_to_2026-12-05.csv` (served from the admin attendance page and dashboard)
