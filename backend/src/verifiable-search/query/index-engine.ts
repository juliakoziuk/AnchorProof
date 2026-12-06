import { BadRequestException } from '@nestjs/common';
import { IvfIndexService } from '../ivf/ivf-index.service';
import { Cluster, euclideanDistance } from '../ivf/cluster';
import { Anchor, AnchoringService, AnchorStream } from '../anchoring/anchoring.service';
import { buildClusterTree, buildGlobalTree, ClusterTree } from '../merkle/cluster-tree.builder';
import { getRangeProof, MerkleBuildResult } from '../merkle/merkle-tree';
import { CentroidEntryDto, ProofBundle, RangeProofDto } from '../merkle/proof.types';
import { SimulatedAttack, VerifiableSearchDto } from './query.dto';
import { msg } from 'src/common/lang';

export const NLIST = 6;
/**
 * Slack when choosing ring boundaries, so the boundary leaves the client
 * checks are strictly outside the ring even with float rounding differences.
 */
const RING_EPS = 1e-9;

export interface IndexedDocument {
  id: string;
  text: string;
  /** Committed into the leaf together with the vector; defaults to { text }. */
  metadata?: Record<string, unknown>;
}

export interface IndexSnapshot {
  clusters: Cluster[];
  trees: ClusterTree[];
  global: MerkleBuildResult;
  anchor: Anchor;
}

export interface SearchResponse {
  results: { id: string; text: string; distance: number; clusterId: number; metadata?: unknown }[];
  proofBundle: ProofBundle;
  anchor: Anchor;
  /** Set when the demo server was asked to misbehave; the client must detect it on its own. */
  simulatedAttack?: SimulatedAttack;
}

/**
 * The index logic shared by the public demo corpus and the users' own collections:
 * build IVF -> Merkle-authenticate -> anchor, and answer a query with a ring proof.
 * Only the embedding differs between them, so it is a constructor argument.
 */
export class IndexEngine {
  constructor(
    private readonly ivf: IvfIndexService,
    private readonly anchoring: AnchoringService,
    private readonly embed: (text: string) => number[],
  ) {}

  /** Builds a new index version and anchors its root in `stream`. */
  build(corpus: IndexedDocument[], stream: AnchorStream): IndexSnapshot {
    const clusters = this.ivf.build(
      corpus.map((doc) => ({ id: doc.id, vector: this.embed(doc.text), metadata: doc.metadata ?? { text: doc.text } })),
      NLIST,
    );
    const trees = clusters.map(buildClusterTree);
    const global = buildGlobalTree(trees, clusters);
    const anchor = this.anchoring.anchorRoot(global.root, stream);
    return { clusters, trees, global, anchor };
  }

  answer(current: IndexSnapshot, previous: IndexSnapshot | null, dto: VerifiableSearchDto): SearchResponse {
    const attack = dto.attack;
    // Attacks only alter the response for this one caller, never the shared index, so a demo
    // deployment may switch them on explicitly with ALLOW_ATTACK_DEMO=true.
    if (attack && process.env.NODE_ENV === 'production' && process.env.ALLOW_ATTACK_DEMO !== 'true') {
      throw new BadRequestException(msg('Attack simulation is available only in the test environment', 'Симуляція атак доступна лише в тестовому середовищі'));
    }
    const snap = attack === 'rollback' && previous ? previous : current;
    const q = this.embed(dto.query);
    const { k } = dto;
    const nprobe = Math.min(dto.nprobe, snap.clusters.length);

    const ranked = this.ivf.centroidDistances(q, snap.clusters);
    let probedIds = ranked.slice(0, nprobe).map((c) => c.clusterId);
    if (attack === 'centroid' && nprobe < ranked.length) {
      // Skip the nearest cluster, take the next one instead.
      probedIds = ranked.slice(1, nprobe + 1).map((c) => c.clusterId);
    }
    const probed = probedIds.map((id) => snap.clusters[id]);

    let top = this.ivf.searchClusters(q, k, probed);
    let hiddenId: string | null = null;
    if (attack === 'hide' && top.length) {
      hiddenId = top[0].id;
      top = this.ivf.searchClusters(q, k + 1, probed).filter((c) => c.id !== hiddenId).slice(0, k);
    }
    const rk = top.length === k ? top[k - 1].distance : Infinity;

    const ranges = probed.map((cluster) => this.ringRange(cluster, snap.trees[cluster.clusterId], q, rk, hiddenId));
    if (attack === 'tamper' && top.length) {
      const leaf = ranges.flatMap((r) => r.leaves).find((l) => l.id === top[0].id);
      if (leaf) leaf.vector = leaf.vector.map((x, i) => (i === 0 ? x + 0.05 : x));
    }

    const centroids: CentroidEntryDto[] = snap.clusters.map((c) => ({
      clusterId: c.clusterId,
      centroid: c.centroid,
      clusterRoot: snap.trees[c.clusterId].merkle.root,
      size: c.vectors.length,
    }));

    return {
      results: top.map((r) => ({
        id: r.id,
        text: String((r.metadata as { text?: string })?.text ?? ''),
        distance: r.distance,
        clusterId: r.clusterId,
        metadata: r.metadata ?? null,
      })),
      proofBundle: {
        protocol: 'ivf-ring-v2',
        indexVersion: snap.anchor.version,
        globalRoot: snap.global.root,
        k,
        nprobe,
        queryVector: q,
        centroids,
        ranges,
        resultIds: top.map((r) => r.id),
      },
      anchor: snap.anchor,
      simulatedAttack: attack,
    };
  }

  /**
   * The contiguous slice of the cluster (sorted by distance to the centroid)
   * whose distances fall in the ring [‖q−c‖ − r_k, ‖q−c‖ + r_k], widened by one
   * leaf on each side so the client can see where the ring ends.
   */
  private ringRange(cluster: Cluster, tree: ClusterTree, q: number[], rk: number, hiddenId: string | null): RangeProofDto {
    const n = cluster.vectors.length;
    if (n === 0) return { clusterId: cluster.clusterId, lo: 0, leaves: [], nodes: [] };
    const dqc = euclideanDistance(q, cluster.centroid);
    const r = cluster.vectors.map((v) => euclideanDistance(v.vector, cluster.centroid));
    let lo = 0;
    while (lo < n && r[lo] < dqc - rk - RING_EPS) lo++;
    let hi = n - 1;
    while (hi >= 0 && r[hi] > dqc + rk + RING_EPS) hi--;
    const from = Math.max(0, lo - 1);
    const to = Math.min(n - 1, hi + 1);

    const leaves = [];
    for (let i = from; i <= to; i++) {
      const v = cluster.vectors[i];
      if (v.id === hiddenId) continue; // simulated incompleteness attack
      leaves.push({ index: i, id: v.id, vector: [...v.vector], metadata: v.metadata ?? null });
    }
    return {
      clusterId: cluster.clusterId,
      lo: from,
      leaves,
      nodes: getRangeProof(tree.merkle.layers, from, to),
    };
  }
}
