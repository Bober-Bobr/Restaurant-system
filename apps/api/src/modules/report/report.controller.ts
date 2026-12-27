import type { Request, Response } from 'express';
import { reportQuerySchema } from './report.schema.js';
import {
  clampOffset, monthWindow, resolveRange, resolveReportRestaurants, type ReportScope,
} from './report.scope.js';
import {
  calendarReport, financeReport, menuReport, scopeReport, staffReport,
} from './report.service.js';
import { funnelReport } from './report.funnel.js';
import { hallsReport } from './report.halls.js';
import { overviewReport } from './report.overview.js';

/**
 * One scope for every report, resolved per request.
 *
 * The ownership check runs on EVERY report rather than once at the top of the
 * router: four endpoints each taking a `restaurantId` is four places to forget
 * it, and the one that was forgotten would hand an owner another owner's figures.
 * It is three lines and a database round trip; the alternative is a data leak
 * that no test on the other three routes would catch.
 */
async function resolveScope(request: Request): Promise<ReportScope> {
  const query = reportQuerySchema.parse(request.query);
  const admin = request.admin!;
  const restaurantIds = await resolveReportRestaurants(
    { id: admin.id, role: admin.role },
    query.restaurantId,
  );
  const tzOffsetMinutes = clampOffset(query.tz);
  const { from, to } = resolveRange(query.from, query.to, tzOffsetMinutes);
  return { restaurantIds, from, to, tzOffsetMinutes };
}

export class ReportController {
  /** The three systems side by side, by month and by restaurant. */
  async overview(request: Request, response: Response) {
    response.json(await overviewReport(await resolveScope(request)));
  }

  /** Profit and loss: the headline, the ledger, bookings, orders, per month, per day. */
  async finance(request: Request, response: Response) {
    response.json(await financeReport(await resolveScope(request)));
  }

  /**
   * One month of bookings across every restaurant and area, with each day's P&L.
   *
   * Same scope resolution as every other report — the ownership check is not
   * skipped because the window is a month rather than a range. Only the window
   * is replaced, by the month asked for.
   */
  async calendar(request: Request, response: Response) {
    const scope = await resolveScope(request);
    const { month } = reportQuerySchema.parse(request.query);
    const window = monthWindow(month, scope.tzOffsetMinutes);
    response.json(await calendarReport({ ...scope, from: window.from, to: window.to }, window.month));
  }

  /** Revenue and spending by restaurant and by hall. */
  async halls(request: Request, response: Response) {
    response.json(await hallsReport(await resolveScope(request)));
  }

  /** Bookings begun in the window: finished, cancelled, deleted or left half-way. */
  async funnel(request: Request, response: Response) {
    response.json(await funnelReport(await resolveScope(request)));
  }

  /** Every dish, with all three systems' prices and how often it was chosen. */
  async menu(request: Request, response: Response) {
    response.json(await menuReport(await resolveScope(request)));
  }

  /** Waiter figures and the staff roster. */
  async staff(request: Request, response: Response) {
    response.json(await staffReport(await resolveScope(request)));
  }

  /** Which restaurants this report covers, and what each has switched on. */
  async scope(request: Request, response: Response) {
    response.json(await scopeReport(await resolveScope(request)));
  }
}
