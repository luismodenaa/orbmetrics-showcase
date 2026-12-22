export class AuthResponseDto {
  token: string
  user: {
    id: string
    name: string
    email: string
  }
}

export class RegisterResponseDto {
  user: {
    id: string
    name: string
    email: string
    createdAt: Date
    updatedAt: Date
  }
}
