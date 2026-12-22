import { ExecutionContext, HttpException, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { AuthGuard } from '@nestjs/passport'
import {
  BillingService,
  type BillingAccess,
} from '@orbmetrics/core'
import { type BillingFeature } from '@orbmetrics/core/billing/billing-features'
import { ALLOW_EXPIRED_SUBSCRIPTION } from './allow-expired-subscription.decorator'
import { BILLING_FEATURE_KEY } from '../common/billing-feature.decorator'
import { assertBillingFeatureAccess } from '../common/billing-feature-access'

export type BillingAuthenticatedRequest = {
  user?: { id: string; ownerId?: string | null; systemRole?: string }
  billingAccess?: BillingAccess
}

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(
    private readonly reflector: Reflector,
    private readonly billingService: BillingService,
  ) {
    super()
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const authenticated = await super.canActivate(context)
    if (!authenticated) return false

    const allowExpired = this.reflector.getAllAndOverride<boolean>(
      ALLOW_EXPIRED_SUBSCRIPTION,
      [context.getHandler(), context.getClass()],
    )
    if (allowExpired) return true

    const request = context.switchToHttp().getRequest<BillingAuthenticatedRequest>()
    const user = request.user
    if (!user || user.systemRole === 'ADMIN') return true

    const access = await this.billingService.getAccess(user.ownerId ?? user.id)
    request.billingAccess = access
    if (!access.allowed) {
      await this.billingService.reconcileMarketplaceAccess(user.ownerId ?? user.id)
      throw new HttpException(
        {
          statusCode: 402,
          error: 'Payment Required',
          message: 'Seu período gratuito terminou. Assine um plano para continuar.',
          subscription: access,
        },
        402,
      )
    }

    // Cota de pedidos excedida bloqueia o acesso ao produto, nunca a coleta: por isso não reconcilia os marketplaces
    // (isso suspenderia as contas) e usa um código próprio. Rotas de recuperação já retornaram acima.
    if (access.productAccessAllowed === false) {
      if (access.orderQuota?.unavailable) {
        // Medição ainda não pronta: indisponibilidade transitória do sistema, não uma cota excedida.
        throw new HttpException(
          {
            statusCode: 503,
            error: "Service Unavailable",
            code: "ORDER_QUOTA_UNAVAILABLE",
            message:
              "Estamos preparando a medição de pedidos do seu plano. Tente novamente em instantes; seus pedidos continuam sendo coletados.",
            subscription: access,
          },
          503,
        )
      }
      throw new HttpException(
        {
          statusCode: 402,
          error: "Payment Required",
          code: "ORDER_QUOTA_EXCEEDED",
          message:
            "Você atingiu o limite de pedidos do plano neste mês. O acesso volta no próximo mês ou ao mudar de plano.",
          subscription: access,
        },
        402,
      )
    }

    const feature = this.reflector.getAllAndOverride<BillingFeature>(
      BILLING_FEATURE_KEY,
      [context.getHandler(), context.getClass()],
    )
    if (feature) assertBillingFeatureAccess(access.accessPlan, feature, access.accessFeatures)
    return true
  }
}
