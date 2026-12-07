import { z } from "zod";

/** Tools que o servidor MCP só expõe ao claude quando quem o abriu foi o app desktop. */
export const INTERACT_TOOLS = ["ask_user", "todo_write"];
/** Liga as tools acima no servidor MCP; vai só no env dele, para não vazar a um `brito` aberto dentro do turno. */
export const DESKTOP_UI_ENV = "BRITO_DESKTOP_UI";

export const questionSchema = z.object({
  question: z.string().min(1).describe("a pergunta, completa e curta"),
  options: z.array(z.object({ label: z.string().min(1).describe("texto do botão, 1 a 5 palavras"), description: z.string().optional().describe("o que a opção implica") })).min(2).max(4).describe("opções distintas; a recomendada vem primeiro. Não inclua \"outra\": o usuário sempre pode digitar a resposta"),
  multi: z.boolean().optional().describe("true = pode escolher mais de uma"),
});
export type Question = z.infer<typeof questionSchema>;
