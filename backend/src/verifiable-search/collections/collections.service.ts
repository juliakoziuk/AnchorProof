import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { createHash } from 'crypto';
import { msg } from 'src/common/lang';
import { IvfIndexService } from '../ivf/ivf-index.service';
import { Anchor, AnchoringService } from '../anchoring/anchoring.service';
import { IndexEngine, IndexSnapshot, SearchResponse } from '../query/index-engine';
import { VerifiableSearchDto } from '../query/query.dto';
import { embedKeywordText } from '../text/keyword-embed';
import { splitPassages } from '../text/passages';
import { SearchDocument } from './search-document.model';

export const MAX_DOCUMENTS = 30;
export const MAX_PASSAGES = 600;

export interface DocumentInfo {
  id: number;
  title: string;
  characters: number;
  passages: number;
  createdAt: Date;
}

export interface CollectionInfo {
  collectionId: string;
  documents: DocumentInfo[];
  passages: number;
  /** Version of the anchored index of this collection (0 while it is empty). */
  indexVersion: number;
  /** A rollback needs an older version to roll back to. */
  canRollback: boolean;
}

/**
 * Search in the user's own documents. Every change (upload / delete) builds a new index
 * version of that user's collection and anchors its root in its own registry stream, so the
 * proof of a search over these documents is checked exactly like the one over the demo corpus.
 * The registry is the same mock, in memory, so after a restart the index is rebuilt on the
 * first request and its version numbering starts again from 1.
 */
@Injectable()
export class CollectionsService {
  private readonly engine: IndexEngine;
  private readonly snapshots = new Map<number, { current: IndexSnapshot; previous: IndexSnapshot | null }>();
  private readonly passageCounts = new Map<number, Map<number, number>>();

  constructor(
    @InjectModel(SearchDocument) private readonly docs: typeof SearchDocument,
    ivf: IvfIndexService,
    private readonly anchoring: AnchoringService,
  ) {
    this.engine = new IndexEngine(ivf, anchoring, embedKeywordText);
  }

  /** Opaque public id of a user's collection, used in the registry paths. */
  collectionId(userId: number): string {
    return createHash('sha256').update(`ap-collection:${userId}`).digest('hex').slice(0, 16);
  }

  private stream = (cid: string) => `collection:${cid}`;

  getAnchor(cid: string, version: number): Anchor | undefined {
    return this.anchoring.getRoot(version, this.stream(cid));
  }

  getLatestAnchor(cid: string): Anchor | undefined {
    return this.anchoring.getLatest(this.stream(cid));
  }

  async info(userId: number): Promise<CollectionInfo> {
    const rows = await this.docs.findAll({ where: { userId }, order: [['id', 'ASC']] });
    await this.ensureSnapshot(userId, rows);
    const cid = this.collectionId(userId);
    const counts = this.passageCounts.get(userId) ?? new Map<number, number>();
    const documents = rows.map((r) => ({
      id: r.id,
      title: r.title,
      characters: r.content.length,
      passages: counts.get(r.id) ?? 0,
      createdAt: r.createdAt,
    }));
    const snap = this.snapshots.get(userId);
    return {
      collectionId: cid,
      documents,
      passages: documents.reduce((s, d) => s + d.passages, 0),
      indexVersion: snap?.current.anchor.version ?? 0,
      canRollback: !!snap?.previous,
    };
  }

  async add(userId: number, title: string, content: string): Promise<CollectionInfo> {
    const text = content.replace(/\u0000/g, '').trim();
    const passages = splitPassages(text);
    if (!passages.length) {
      throw new BadRequestException(msg('The document has no text to search in', 'У документі немає тексту, у якому можна шукати'));
    }
    const rows = await this.docs.findAll({ where: { userId } });
    if (rows.length >= MAX_DOCUMENTS) {
      throw new BadRequestException(msg(`At most ${MAX_DOCUMENTS} documents can be added. Delete one first.`, `Можна додати не більше ${MAX_DOCUMENTS} документів. Спершу видаліть якийсь.`));
    }
    const total = rows.reduce((s, r) => s + splitPassages(r.content).length, 0) + passages.length;
    if (total > MAX_PASSAGES) {
      throw new BadRequestException(msg('Too much text in total. Delete a document or add a shorter one.', 'Забагато тексту загалом. Видаліть документ або додайте коротший.'));
    }
    await this.docs.create({ userId, title: title.trim().slice(0, 255), content: text });
    await this.rebuild(userId);
    return this.info(userId);
  }

  async remove(userId: number, id: number): Promise<CollectionInfo> {
    const row = await this.docs.findOne({ where: { id, userId } });
    if (!row) throw new NotFoundException(msg('Document not found', 'Документ не знайдено'));
    await row.destroy();
    await this.rebuild(userId);
    return this.info(userId);
  }

  async search(userId: number, dto: VerifiableSearchDto): Promise<SearchResponse & { collectionId: string }> {
    const rows = await this.docs.findAll({ where: { userId }, order: [['id', 'ASC']] });
    const snap = await this.ensureSnapshot(userId, rows);
    if (!snap) {
      throw new BadRequestException(msg('Add at least one document first', 'Спершу додайте хоча б один документ'));
    }
    const res = this.engine.answer(snap.current, snap.previous, dto);
    return { ...res, collectionId: this.collectionId(userId) };
  }

  /** Builds the index of the current documents as a new anchored version. */
  private async rebuild(userId: number): Promise<void> {
    const rows = await this.docs.findAll({ where: { userId }, order: [['id', 'ASC']] });
    this.build(userId, rows, true);
  }

  private async ensureSnapshot(userId: number, rows: SearchDocument[]) {
    if (!this.snapshots.has(userId) && rows.length) this.build(userId, rows, false);
    return this.snapshots.get(userId) ?? null;
  }

  private build(userId: number, rows: SearchDocument[], keepPrevious: boolean) {
    const counts = new Map<number, number>();
    const corpus = rows.flatMap((row) => {
      const passages = splitPassages(row.content);
      counts.set(row.id, passages.length);
      return passages.map((text, i) => ({
        id: `${row.id}:${i + 1}`,
        text,
        metadata: { text, title: row.title, part: i + 1 },
      }));
    });
    this.passageCounts.set(userId, counts);
    if (!corpus.length) {
      this.snapshots.delete(userId);
      return;
    }
    const old = this.snapshots.get(userId);
    const current = this.engine.build(corpus, this.stream(this.collectionId(userId)));
    this.snapshots.set(userId, { current, previous: keepPrevious && old ? old.current : null });
  }
}
