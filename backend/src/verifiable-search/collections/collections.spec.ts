import { IvfIndexService } from '../ivf/ivf-index.service';
import { AnchoringService } from '../anchoring/anchoring.service';
import { SIMULATED_ATTACKS } from '../query/query.dto';
import { embedKeywordText } from '../text/keyword-embed';
import { splitPassages, MAX_PASSAGE_CHARS } from '../text/passages';
import { CollectionsService } from './collections.service';
import { embedKeywordText as clientEmbed, verifySearchResult } from '../../../../verification-sdk/src';

/** A table of documents in memory, with the few Sequelize calls the service uses. */
class FakeDocs {
  rows: any[] = [];
  private seq = 0;
  async findAll({ where }: any) {
    return this.rows.filter((r) => r.userId === where.userId);
  }
  async findOne({ where }: any) {
    return this.rows.find((r) => r.id === where.id && r.userId === where.userId) ?? null;
  }
  async create(v: any) {
    const row = {
      ...v,
      id: ++this.seq,
      createdAt: new Date(),
      destroy: async () => {
        this.rows = this.rows.filter((r) => r !== row);
      },
    };
    this.rows.push(row);
    return row;
  }
}

const CONTRACT = `Договір поставки №17

1. Постачальник зобов'язується поставити товар у строк до 30 днів після оплати.

2. Покупець зобов'язується оплатити товар протягом 10 банківських днів з дня виставлення рахунку.

3. За прострочення поставки постачальник сплачує пеню у розмірі 0,1 відсотка вартості товару за кожен день.

4. Усі спори вирішуються в господарському суді за місцезнаходженням відповідача.`;

const LEASE = `Договір оренди приміщення

Орендодавець передає орендареві в тимчасове користування офісне приміщення площею 45 квадратних метрів.

Орендна плата становить 18 000 гривень на місяць і вноситься до п'ятого числа поточного місяця.

Орендар зобов'язаний утримувати приміщення в належному технічному і санітарному стані.`;

describe('keyword embedding', () => {
  it('is identical in the backend and in the client SDK', () => {
    for (const t of ['строки поставки товару', 'Орендна плата 18 000 грн', 'a b c', '', 'Договір №17, редакція 3']) {
      expect(embedKeywordText(t)).toEqual(clientEmbed(t));
    }
  });

  it('puts different forms of a word close together', () => {
    const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
    expect(dot(embedKeywordText('договору поставки'), embedKeywordText('договір поставка'))).toBeGreaterThan(0.99);
  });
});

describe('splitPassages', () => {
  it('keeps short paragraphs and cuts long ones at sentence ends', () => {
    expect(splitPassages('Перший абзац із достатньою довжиною.\n\nДругий абзац також довгий.')).toHaveLength(2);
    const long = Array.from({ length: 40 }, (_, i) => `Це речення номер ${i} у дуже довгому абзаці.`).join(' ');
    const parts = splitPassages(long);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.every((p) => p.length <= MAX_PASSAGE_CHARS)).toBe(true);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(long);
  });

  it('glues a heading to the passage after it and ignores empty text', () => {
    expect(splitPassages('Розділ 1\n\nТекст розділу, який достатньо довгий для окремого уривка.')).toHaveLength(1);
    expect(splitPassages('  \n\n  ')).toEqual([]);
  });
});

describe('search in my documents (collections)', () => {
  const anchoring = new AnchoringService();
  const docs = new FakeDocs();
  const service = new CollectionsService(docs as any, new IvfIndexService(), anchoring);
  const USER = 7;
  const chainOf = (cid: string) => ({
    getRoot: async (v: number) => anchoring.getRoot(v, `collection:${cid}`) ?? null,
    getLatestVersion: async () => anchoring.getLatest(`collection:${cid}`)?.version ?? null,
  });

  it('refuses to search an empty collection', async () => {
    await expect(service.search(USER, { query: 'поставка', k: 3, nprobe: 2 })).rejects.toThrow();
  });

  it('indexes uploaded documents, finds the right passage and proves it', async () => {
    await service.add(USER, 'поставка.txt', CONTRACT);
    const info = await service.add(USER, 'оренда.txt', LEASE);
    expect(info.documents).toHaveLength(2);
    expect(info.indexVersion).toBe(2);
    expect(info.canRollback).toBe(true);

    const res = await service.search(USER, { query: 'строки поставки товару', k: 2, nprobe: 3 });
    expect(res.results[0].text).toContain('30 днів');
    const verdict = await verifySearchResult(res.proofBundle, chainOf(res.collectionId), {
      queryVector: clientEmbed('строки поставки товару'),
    });
    expect(verdict.valid).toBe(true);
  });

  it.each(SIMULATED_ATTACKS)('rejects the "%s" attack on my documents', async (attack) => {
    const res = await service.search(USER, { query: 'орендна плата за приміщення', k: 2, nprobe: 3, attack });
    const verdict = await verifySearchResult(res.proofBundle, chainOf(res.collectionId), {
      queryVector: clientEmbed('орендна плата за приміщення'),
    });
    expect(verdict.valid).toBe(false);
  });

  it('keeps users apart and builds a new version on delete', async () => {
    await expect(service.search(8, { query: 'поставка', k: 1, nprobe: 1 })).rejects.toThrow();
    expect(service.collectionId(7)).not.toBe(service.collectionId(8));
    const before = (await service.info(USER)).indexVersion;
    const after = await service.remove(USER, (await service.info(USER)).documents[0].id);
    expect(after.indexVersion).toBe(before + 1);
    expect(after.documents).toHaveLength(1);
    await expect(service.remove(8, 1)).rejects.toThrow();
  });

  it('works with a single short document', async () => {
    const one = new CollectionsService(new FakeDocs() as any, new IvfIndexService(), new AnchoringService());
    await one.add(1, 'нотатка', 'Одна коротка нотатка про оплату рахунку.');
    const res = await one.search(1, { query: 'оплата рахунку', k: 3, nprobe: 2 });
    expect(res.results).toHaveLength(1);
  });
});
