/** Erro de regra do app, com a mensagem pronta para mostrar na tela. O status segue os códigos HTTP (400, 401, 404, 409). */
export class ApiError extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
    this.name = 'ApiError';
  }
}
