import { questionSchema } from "./question.js";
import { defineTool } from "./registry.js";

// Só o app desktop importa este módulo (ver INTERACT_TOOLS em question.ts).
defineTool({
  name: "ask_user",
  description: "Pergunta algo ao usuário com botões de resposta e espera. Use só quando a decisão é dele e muda o que você fará; não use para pedir permissão nem para o que dá para descobrir no código.",
  schema: questionSchema,
  async run(q, ctx) {
    const a = ctx.question ? await ctx.question(q) : null;
    return a === null ? "O usuário não respondeu. Siga com a opção mais segura e diga qual foi." : `Resposta do usuário: ${a}`;
  },
});
