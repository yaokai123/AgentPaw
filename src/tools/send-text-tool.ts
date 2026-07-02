import { Tool, ToolDefinition, ToolExecutionContext, ToolStructuredOutput } from '../types/tool';

export class SendTextTool implements Tool {
  definition: ToolDefinition = {
    name: 'send_text',
    description: 'Send a user-visible text message through the current channel. Split long content into multiple concise messages.',
    transcriptMode: 'outbound_message',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Text to send to the user.',
        },
      },
      required: ['text'],
    },
  };

  async execute(args: { text: string }, context: ToolExecutionContext): Promise<ToolStructuredOutput> {
    const text = args.text?.trim();

    if (!context.channel) {
      throw new Error('send_text requires channel context');
    }

    if (!text) {
      throw new Error('text cannot be empty');
    }

    const chatId = context.channel.chatId;
    await context.channel.reply(chatId, text);

    return {
      content: 'sent',
      status: 'success',
      ok: true,
      deliveryEvidence: [{
        type: 'text',
        status: 'sent',
        surface: context.surface,
        chatId,
        textPreview: text.slice(0, 120),
        textLength: text.length,
      }],
    };
  }
}
