import { Body, Controller, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { WaitlistService } from "./waitlist.service";
import { JoinWaitlistDto } from "./dto/join-waitlist.dto";

@Controller("waitlist")
export class WaitlistController {
  constructor(private readonly waitlistService: WaitlistService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  join(@Body() dto: JoinWaitlistDto) {
    return this.waitlistService.join(dto.email);
  }
}
