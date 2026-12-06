import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class AddDocumentDto {
  @ApiProperty({ example: 'договір-17.txt', description: 'Name shown next to the passages found in this document.' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title: string;

  @ApiProperty({ description: 'Plain text of the document (up to 100 000 characters).' })
  @IsString()
  @MinLength(1)
  @MaxLength(100_000)
  content: string;
}
