import { Injectable, Logger, UnauthorizedException } from '@nestjs/common'
import { NotificationType } from '@prisma/client'
import axios from 'axios'
import { IntegrationsService } from '../integrations/integrations.service'
import { NotificationService } from '../notifications/notification.service'
import { MarketplaceAccountRepository } from './marketplace-account.repository'

@Injectable()
export class TokenHealthService {
  private readonly logger = new Logger(TokenHealthService.name)

  constructor(
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly integrationsService: IntegrationsService,
    private readonly notificationService: NotificationService,
  ) {}

  private isInvalidTokenError(err: unknown): boolean {
    if (err instanceof UnauthorizedException) {
      return true
    }

    if (!axios.isAxiosError(err)) {
      return false
    }

    const status = err.response?.status
    const errorCode = (err.response?.data as Record<string, unknown> | undefined)?.error

    return status === 401 || errorCode === 'invalid_grant'
  }

  async checkHealth(accountId: string): Promise<'healthy' | 'invalid'> {
    const account = await this.accountRepository.findById(accountId)
    if (!account) return 'invalid'
    if (!account.isActive) {
      // Inatividade pode ser uma suspensão temporária de billing. Não transforme
      // esse estado operacional em evidência de que o token expirou.
      return 'invalid'
    }

    try {
      const integration = this.integrationsService.resolve(account.marketplace)
      const token = await integration.getValidToken(account.id)
      await integration.getSellerInfo(token, account.id)
      await this.accountRepository.update(accountId, { tokenStatus: 'healthy' })
      return 'healthy'
    } catch (err) {
      // 429 = rate limit, não token inválido — preserva status atual e retorna healthy
      const isRateLimit = axios.isAxiosError(err) && err.response?.status === 429
      if (isRateLimit) {
        this.logger.warn(`checkHealth rate-limited para conta ${accountId} — preservando tokenStatus atual`)
        return account.tokenStatus === 'invalid' ? 'invalid' : 'healthy'
      }

      if (this.isInvalidTokenError(err)) {
        const wasAlreadyInvalid = account.tokenStatus === 'invalid'
        await this.accountRepository.update(accountId, { tokenStatus: 'invalid' })
        if (!wasAlreadyInvalid) {
          await this.notificationService.createOnce(
            account.userId,
            NotificationType.MARKETPLACE_DISCONNECTED,
            'Token expirado',
            `Token do ${account.marketplace.replace(/_/g, ' ')} expirou. Reconecte sua conta para retomar a sincronização.`,
            `marketplace-disconnected:${account.id}:${account.tokenExpiresAt.toISOString()}`,
            { marketplaceAccountId: account.id, actionUrl: "/dashboard/marketplaces" },
          )
        }
        return 'invalid'
      }

      this.logger.warn(
        `checkHealth falhou para conta ${accountId} sem evidência de token inválido — preservando tokenStatus atual: ${String(err)}`,
      )
      return account.tokenStatus === 'invalid' ? 'invalid' : 'healthy'
    }
  }

  /**
   * Renova proativamente tokens que irão expirar nas próximas `windowHours` horas.
   * Chame a cada 1h pelo scheduler — previne invalid_grant após restart do servidor.
   */
  async proactiveRefreshExpiringSoon(windowHours = 3): Promise<{
    eligible: number
    refreshed: number
    invalidated: number
    failed: number
  }> {
    const threshold = new Date(Date.now() + windowHours * 60 * 60 * 1000)
    let refreshed = 0
    let invalidated = 0
    let failed = 0

    const accounts = await this.accountRepository.findActiveExpiringBefore(threshold)

    if (accounts.length === 0) {
      return { eligible: 0, refreshed: 0, invalidated: 0, failed: 0 }
    }

    this.logger.log(`Renovação proativa: ${accounts.length} conta(s) com token expirando em menos de ${windowHours}h`)

    for (const account of accounts) {
      const claimed = await this.accountRepository.tryClaimTokenRefresh(
        account.id,
        account.refreshToken,
      )
      if (!claimed) {
        continue
      }

      try {
        const integration = this.integrationsService.resolve(account.marketplace)
        const tokens = await integration.refreshAccessToken(account.refreshToken, account.id)
        const tokenExpiresAt = new Date(Date.now() + tokens.expiresIn * 1000)

        await this.accountRepository.update(account.id, {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          tokenExpiresAt,
          isRefreshing: false,
          tokenStatus: 'healthy',
        })

        refreshed += 1
        this.logger.log(`Token renovado proativamente para conta ${account.id}`)
      } catch (err) {
        const isInvalidGrant =
          axios.isAxiosError(err) &&
          (err.response?.data as Record<string, unknown>)?.error === 'invalid_grant'

        await this.accountRepository.update(account.id, {
          isRefreshing: false,
          ...(isInvalidGrant ? { isActive: false, tokenStatus: 'invalid' } : {}),
        })

        if (isInvalidGrant) {
          invalidated += 1
          this.logger.warn(`invalid_grant na renovação proativa — conta ${account.id} desconectada`)
          const wasAlreadyInvalid = account.tokenStatus === 'invalid'
          if (!wasAlreadyInvalid) {
            await this.notificationService.createOnce(
              account.userId,
              NotificationType.MARKETPLACE_DISCONNECTED,
              'Token expirado',
              `Token do ${account.marketplace.replace(/_/g, ' ')} expirou. Reconecte sua conta para retomar a sincronização.`,
              `marketplace-disconnected:${account.id}:${account.tokenExpiresAt.toISOString()}`,
              { marketplaceAccountId: account.id, actionUrl: "/dashboard/marketplaces" },
            )
          }
        } else {
          failed += 1
          this.logger.error(`Erro na renovação proativa do token da conta ${account.id}: ${String(err)}`)
        }
      }
    }

    return {
      eligible: accounts.length,
      refreshed,
      invalidated,
      failed,
    }
  }
}
