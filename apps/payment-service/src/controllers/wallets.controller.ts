import { ApiErrorResponse, COMMON_ERRORS, ParseIdPipe, rupeesToPaise } from '@app/common';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { CUSTOMER_ID_PARAM } from '../constants.js';
import { ERRORS } from '../constants/errors.js';
import { TopUpWalletDto } from '../dto/top-up-wallet.dto.js';
import { WalletResponseDto } from '../dto/wallet-response.dto.js';
import { toWalletResponse } from '../mappers/wallet.mapper.js';
import { WalletsService } from '../services/wallets.service.js';

/** HTTP only: validated DTO in, service call, response DTO out. */
@ApiTags('Wallets')
@ApiErrorResponse(HttpStatus.INTERNAL_SERVER_ERROR, COMMON_ERRORS.INTERNAL_ERROR)
@Controller({ path: 'wallets', version: '1' })
export class WalletsController {
  constructor(private readonly walletsService: WalletsService) {}

  @ApiOperation({
    summary: 'Top up a wallet',
    description:
      'Adds money to the customer’s test wallet, which WALLET payments are charged from. The first top-up creates the wallet. Concurrent top-ups never overwrite each other.',
  })
  @ApiParam(CUSTOMER_ID_PARAM)
  @ApiOkResponse({ description: 'The wallet with its new balance.', type: WalletResponseDto })
  @ApiErrorResponse(
    HttpStatus.BAD_REQUEST,
    COMMON_ERRORS.INVALID_ID,
    COMMON_ERRORS.VALIDATION_FAILED,
  )
  @ApiErrorResponse(HttpStatus.UNPROCESSABLE_ENTITY, ERRORS.WALLET_BALANCE_LIMIT_EXCEEDED)
  @Post(':customerId/top-up')
  @HttpCode(HttpStatus.OK)
  public async topUp(
    @Param('customerId', ParseIdPipe) customerId: string,
    @Body() dto: TopUpWalletDto,
  ): Promise<WalletResponseDto> {
    const wallet = await this.walletsService.topUp(customerId, rupeesToPaise(dto.amount));
    return toWalletResponse(wallet);
  }

  @ApiOperation({ summary: 'Get a wallet', description: 'Returns the customer’s wallet balance.' })
  @ApiParam(CUSTOMER_ID_PARAM)
  @ApiOkResponse({ description: 'The wallet.', type: WalletResponseDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, COMMON_ERRORS.INVALID_ID)
  @ApiErrorResponse(HttpStatus.NOT_FOUND, ERRORS.WALLET_NOT_FOUND)
  @Get(':customerId')
  public async getByCustomerId(
    @Param('customerId', ParseIdPipe) customerId: string,
  ): Promise<WalletResponseDto> {
    return toWalletResponse(await this.walletsService.getByCustomerId(customerId));
  }
}
