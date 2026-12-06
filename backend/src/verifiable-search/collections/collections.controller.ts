import { Body, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiCookieAuth, ApiNotFoundResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { CookieAuthGuard, CurrentUserId } from 'src/auth/cookie-auth.guard';
import { ErrorResponse } from '../../docs/api-models';
import { VerifiableSearchDto } from '../query/query.dto';
import { AddDocumentDto } from './collections.dto';
import { CollectionsService } from './collections.service';

/** Search in the signed-in user's own documents (cookie auth). */
@ApiTags('Verifiable search')
@ApiCookieAuth('session')
@ApiUnauthorizedResponse({ description: 'No valid session cookie.', type: ErrorResponse })
@Controller('verifiable-search/my')
@UseGuards(CookieAuthGuard)
export class MyCollectionController {
  constructor(private readonly collections: CollectionsService) {}

  @Get('documents')
  @ApiOperation({ summary: 'My documents and the state of their index' })
  documents(@CurrentUserId() userId: number) {
    return this.collections.info(userId);
  }

  @Post('documents')
  @ApiOperation({
    summary: 'Add a document to my collection',
    description: 'Splits the text into passages and builds a new anchored version of the index of my documents.',
  })
  @ApiBadRequestResponse({ description: 'Empty text or a limit is exceeded.', type: ErrorResponse })
  add(@CurrentUserId() userId: number, @Body() dto: AddDocumentDto) {
    return this.collections.add(userId, dto.title, dto.content);
  }

  @Delete('documents/:id')
  @ApiOperation({ summary: 'Delete one of my documents', description: 'Builds a new anchored version of the index.' })
  @ApiNotFoundResponse({ description: 'No such document of mine.', type: ErrorResponse })
  remove(@CurrentUserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.collections.remove(userId, id);
  }

  @Post('search')
  @ApiOperation({
    summary: 'Verifiable search in my documents',
    description: 'Same proof bundle as /verifiable-search/search, but over my own documents.',
  })
  @ApiBadRequestResponse({ description: 'No documents yet, invalid parameters, or `attack` used in production.', type: ErrorResponse })
  search(@CurrentUserId() userId: number, @Body() dto: VerifiableSearchDto) {
    return this.collections.search(userId, dto);
  }
}

/**
 * The registry of a collection, read by the client when it verifies an answer. Public like the
 * demo one: it holds only roots and version numbers, and the id is not guessable from a user id.
 */
@ApiTags('Verifiable search')
@Controller('verifiable-search/collections')
export class CollectionAnchorController {
  constructor(private readonly collections: CollectionsService) {}

  @Get(':cid/latest')
  @ApiOperation({ summary: 'Latest anchored index version of a collection' })
  @ApiNotFoundResponse({ description: 'Nothing anchored yet.', type: ErrorResponse })
  latest(@Param('cid') cid: string) {
    const anchor = this.collections.getLatestAnchor(cid);
    if (!anchor) throw new NotFoundException('No index anchored yet');
    return anchor;
  }

  @Get(':cid/root/:version')
  @ApiOperation({ summary: 'Anchored root of a collection version' })
  @ApiNotFoundResponse({ description: 'No anchor for this version.', type: ErrorResponse })
  root(@Param('cid') cid: string, @Param('version', ParseIntPipe) version: number) {
    const anchor = this.collections.getAnchor(cid, version);
    if (!anchor) throw new NotFoundException('No anchor for this index version');
    return anchor;
  }
}
