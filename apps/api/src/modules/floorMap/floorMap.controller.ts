import type { Request, Response } from 'express';
import { DEFAULT_SECTION } from '../../utils/section.js';
import { FloorMapRepository } from './floorMap.repository.js';
import {
  createAreaSchema, createTableSchema, dayLayoutSchema, daySchema, idSchema, mergeTablesSchema, printSchema, scheduleSchema,
  updateAreaSchema, updateTableSchema,
} from './floorMap.schema.js';
import { dayKey } from '../../utils/floorBooking.js';
import { buildFloorPlanPdf } from './floorMap.pdf.service.js';
import { FloorMapService } from './floorMap.service.js';

const service = new FloorMapService(new FloorMapRepository());

// Both set by `requireRestaurant`, which the router is mounted behind.
const scope = (request: Request) => [request.restaurantId!, request.section ?? DEFAULT_SECTION] as const;

// A hostess changes one day's tables only — see `assertDayOnly`.
const dayOnly = (request: Request) => request.admin?.role === 'HOSTESS';

export class FloorMapController {
  /** With `?date=`, the tables that day is drawn from; without, the standing layout. */
  async get(request: Request, response: Response) {
    const { date } = daySchema.parse(request.query);
    response.json(await service.getMap(...scope(request), date));
  }

  /** What is taken on a day — today when the caller names none. */
  async getDay(request: Request, response: Response) {
    const { date } = daySchema.parse(request.query);
    response.json(await service.getDay(...scope(request), date ?? dayKey(new Date())));
  }

  /** The schedule, past and future, between two days. */
  async getSchedule(request: Request, response: Response) {
    const { from, to } = scheduleSchema.parse(request.query);
    response.json(await service.getSchedule(...scope(request), from, to));
  }

  /**
   * The printable plan of one area for one day. Streamed rather than buffered:
   * a venue-sized plan is a few hundred kilobytes and there is nothing to do
   * with it in between.
   */
  async printArea(request: Request, response: Response) {
    const { id } = idSchema.parse(request.params);
    // The sheet is translated whole and its times are the reader's own, so both
    // come from the request; the schema clamps the offset.
    const { date, lang, tz } = printSchema.parse(request.query);
    const day = date ?? dayKey(new Date());
    const plan = await service.getPrintablePlan(...scope(request), id, day);
    const doc = buildFloorPlanPdf({ ...plan, lang, tzOffsetMinutes: tz });
    response.setHeader('Content-Type', 'application/pdf');
    // A name the admin can file: the area and the day it is a plan OF.
    const safe = plan.area.name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'area';
    response.setHeader('Content-Disposition', `attachment; filename="${safe}-${day}.pdf"`);
    doc.pipe(response);
    doc.end();
  }

  async createArea(request: Request, response: Response) {
    const payload = createAreaSchema.parse(request.body);
    response.status(201).json(await service.createArea(...scope(request), payload));
  }

  async updateArea(request: Request, response: Response) {
    const { id } = idSchema.parse(request.params);
    const payload = updateAreaSchema.parse(request.body);
    response.json(await service.updateArea(...scope(request), id, payload));
  }

  /** Give an area a layout of its own on one day (copy-on-first-change). */
  async forkDay(request: Request, response: Response) {
    const { id } = idSchema.parse(request.params);
    const { day } = dayLayoutSchema.parse(request.body);
    response.json(await service.forkDay(...scope(request), id, day));
  }

  async createTable(request: Request, response: Response) {
    const payload = createTableSchema.parse(request.body);
    response.status(201).json(await service.createTable(...scope(request), payload, dayOnly(request)));
  }

  async updateTable(request: Request, response: Response) {
    const { id } = idSchema.parse(request.params);
    const payload = updateTableSchema.parse(request.body);
    response.json(await service.updateTable(...scope(request), id, payload, dayOnly(request)));
  }

  /** Several tables pushed together into one; the first id is the one that stays. */
  async mergeTables(request: Request, response: Response) {
    const payload = mergeTablesSchema.parse(request.body);
    response.json(await service.mergeTables(...scope(request), payload, dayOnly(request)));
  }

  async deleteTable(request: Request, response: Response) {
    const { id } = idSchema.parse(request.params);
    await service.deleteTable(...scope(request), id, dayOnly(request));
    response.status(204).send();
  }
}
