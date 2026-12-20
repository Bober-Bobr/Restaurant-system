import type { Request, Response } from 'express';
import { CompanyNoteRepository } from './companyNote.repository.js';
import { categoryIdSchema, categorySchema, listNotesSchema, noteIdSchema, noteSchema } from './companyNote.schema.js';
import { CompanyNoteService } from './companyNote.service.js';

const service = new CompanyNoteService(new CompanyNoteRepository());

/** The author is always the token's own id; no request can name another. */
const author = (request: Request) => request.admin!.id;
const noteId = (request: Request) => noteIdSchema.parse(request.params).id;

export class CompanyNoteController {
  async list(request: Request, response: Response) {
    response.json(await service.list(author(request), listNotesSchema.parse(request.query)));
  }

  async summary(request: Request, response: Response) {
    response.json(await service.summary(author(request)));
  }

  async get(request: Request, response: Response) {
    response.json(await service.get(author(request), noteId(request)));
  }

  async save(request: Request, response: Response) {
    response.json(await service.save(author(request), noteId(request), noteSchema.parse(request.body)));
  }

  async trash(request: Request, response: Response) {
    await service.trash(author(request), noteId(request));
    response.status(204).send();
  }

  async restore(request: Request, response: Response) {
    await service.restore(author(request), noteId(request));
    response.status(204).send();
  }

  async destroy(request: Request, response: Response) {
    await service.destroy(author(request), noteId(request));
    response.status(204).send();
  }

  async categories(request: Request, response: Response) {
    response.json(await service.categories(author(request)));
  }

  async addCategory(request: Request, response: Response) {
    response.status(201).json(await service.addCategory(author(request), categorySchema.parse(request.body).name));
  }

  async removeCategory(request: Request, response: Response) {
    await service.removeCategory(author(request), categoryIdSchema.parse(request.params).id);
    response.status(204).send();
  }
}
