import { Injectable } from "@nestjs/common";
import { WaitlistRepository } from "./waitlist.repository";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";

@Injectable()
export class WaitlistService {
  constructor(
    private readonly waitlistRepository: WaitlistRepository,
    private readonly posthogService: PosthogService,
  ) {}

  async join(email: string): Promise<{ message: string }> {
    await this.waitlistRepository.upsert(email.toLowerCase().trim());

    this.posthogService.capture({
      distinctId: email.toLowerCase().trim(),
      event: POSTHOG_API_EVENTS.waitlistJoined,
    });

    return { message: "E-mail cadastrado com sucesso." };
  }
}
