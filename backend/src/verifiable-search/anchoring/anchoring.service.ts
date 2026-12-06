import { Injectable } from '@nestjs/common';
import { hashLeaf } from '../merkle/merkle-tree';

export interface Anchor {
  version: number;
  root: string;
  timestamp: number;
  txHash: string;
}

/**
 * - `index`: versions of the verifiable-search index; clients require the latest.
 * - `documents`: Anchor API epochs (batches of document hashes).
 * - `collection:<id>`: the index of one user's own documents (one stream per user).
 * Each stream corresponds to its own MerkleAnchor.sol deployment, so a
 * document epoch never counts as a newer index version.
 */
export type AnchorStream = string;

/**
 * MOCK anchoring service — stands in for contracts/MerkleAnchor.sol until
 * it is actually deployed to Polygon Amoy (task "Hardhat-проект + деплой
 * MerkleAnchor.sol" is still open). Same read/write shape as the contract
 * (anchorRoot/getRoot/latestVersion), so a later `PolygonAnchoringService`
 * built on viem is a drop-in replacement. The roots themselves are in memory;
 * a stream that must survive restarts (documents) is reloaded with restore().
 */
@Injectable()
export class AnchoringService {
  private readonly streams = new Map<AnchorStream, { anchors: Map<number, Anchor>; latest: number }>();

  private stream(name: AnchorStream) {
    let s = this.streams.get(name);
    if (!s) {
      s = { anchors: new Map(), latest: 0 };
      this.streams.set(name, s);
    }
    return s;
  }

  anchorRoot(root: string, stream: AnchorStream = 'index'): Anchor {
    const s = this.stream(stream);
    s.latest += 1;
    const anchor: Anchor = {
      version: s.latest,
      root,
      timestamp: Date.now(),
      txHash: hashLeaf(`mock-tx:${stream}:${s.latest}:${root}:${Date.now()}`),
    };
    s.anchors.set(s.latest, anchor);
    return anchor;
  }

  /** Loads previously anchored roots (e.g. from the database) and continues numbering after them. */
  restore(stream: AnchorStream, anchors: Anchor[]): void {
    const s = this.stream(stream);
    for (const a of anchors) {
      s.anchors.set(a.version, a);
      s.latest = Math.max(s.latest, a.version);
    }
  }

  getRoot(version: number, stream: AnchorStream = 'index'): Anchor | undefined {
    return this.stream(stream).anchors.get(version);
  }

  getLatest(stream: AnchorStream = 'index'): Anchor | undefined {
    const s = this.stream(stream);
    return s.anchors.get(s.latest);
  }
}
