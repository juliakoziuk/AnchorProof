import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { JwtService } from '@nestjs/jwt';
import { IvfIndexService } from './ivf/ivf-index.service';
import { AnchoringService } from './anchoring/anchoring.service';
import { QueryService } from './query/query.service';
import { QueryController } from './query/query.controller';
import { SearchDocument } from './collections/search-document.model';
import { CollectionsService } from './collections/collections.service';
import { CollectionAnchorController, MyCollectionController } from './collections/collections.controller';

@Module({
  imports: [SequelizeModule.forFeature([SearchDocument])],
  controllers: [QueryController, MyCollectionController, CollectionAnchorController],
  providers: [IvfIndexService, AnchoringService, QueryService, CollectionsService, JwtService],
  // Anchor API anchors its document batches through the same (mock) contract.
  exports: [AnchoringService],
})
export class VerifiableSearchModule {}
