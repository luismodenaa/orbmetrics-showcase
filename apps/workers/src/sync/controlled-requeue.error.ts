import { UnrecoverableError } from "bullmq";

/**
 * Encerra a tentativa atual sem retry nativo quando uma continuação equivalente
 * já foi persistida em outra entrada da fila. É um sinal de controle esperado,
 * não um incidente técnico para o Sentry.
 */
export class ControlledRequeueError extends UnrecoverableError {
  constructor(message: string) {
    super(message);
    this.name = "ControlledRequeueError";
  }
}
