import { Injectable, OnModuleInit } from '@nestjs/common';
import { IvfIndexService } from '../ivf/ivf-index.service';
import { AnchoringService, Anchor } from '../anchoring/anchoring.service';
import { DEMO_CORPUS, DemoDocument, embedText } from './demo-corpus';
import { VerifiableSearchDto } from './query.dto';
import { IndexEngine, IndexSnapshot, SearchResponse } from './index-engine';

export type { SearchResponse } from './index-engine';

/** Documents added after v1, so a rollback to v1 is observable in the demo. */
const ADDED_IN_V2 = 3;

/**
 * Authenticated IVF search with ring range proofs (protocol ivf-ring-v2,
 * thesis-plan.md section 4) over the public demo corpus: build IVF index ->
 * Merkle-authenticate it -> anchor the root (mocked, see AnchoringService) ->
 * answer queries with a proof bundle that lets a client check correctness,
 * completeness relative to nprobe, and freshness on its own (verification-sdk).
 * The index logic itself lives in IndexEngine, which the users' own collections share.
 */
@Injectable()
export class QueryService implements OnModuleInit {
  private readonly engine: IndexEngine;
  private current!: IndexSnapshot;
  /** The previous version, kept only so the demo can simulate a rollback attack. */
  private previous: IndexSnapshot | null = null;

  constructor(
    ivf: IvfIndexService,
    private readonly anchoring: AnchoringService,
  ) {
    this.engine = new IndexEngine(ivf, anchoring, embedText);
  }

  onModuleInit() {
    this.rebuildIndex(DEMO_CORPUS.slice(0, DEMO_CORPUS.length - ADDED_IN_V2));
    this.rebuildIndex(DEMO_CORPUS);
  }

  /** Builds and anchors a new index version; run on every corpus change in a real deployment. */
  rebuildIndex(corpus: DemoDocument[] = DEMO_CORPUS): Anchor {
    const snap = this.engine.build(corpus, 'index');
    this.previous = this.current ?? null;
    this.current = snap;
    return snap.anchor;
  }

  getAnchor(version: number): Anchor | undefined {
    return this.anchoring.getRoot(version, 'index');
  }

  getLatestAnchor(): Anchor | undefined {
    return this.anchoring.getLatest('index');
  }

  search(dto: VerifiableSearchDto): SearchResponse {
    return this.engine.answer(this.current, this.previous, dto);
  }
}
