import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { FeishuBot } from '../src/feishu';

describe('Feishu live channel canary', () => {
  test('matches an exact external challenge and sends a strict acknowledgement without provider inference', async () => {
    let dispatcher: any;
    let providerCalls = 0;
    let verified: any;
    let closed = false;
    const sent: Array<{ chatId: string; text: string }> = [];
    const bot = new FeishuBot({
      appId: 'test-app',
      appSecret: 'test-secret',
    }, {
      client: {} as any,
      wsClient: {
        start: async ({ eventDispatcher }: any) => {
          dispatcher = eventDispatcher;
        },
        close: () => {
          closed = true;
        },
      } as any,
      sender: {
        replyStrict: async (chatId: string, text: string) => {
          sent.push({ chatId, text });
        },
      } as any,
      agentServices: {
        aiService: {
          chat: async () => {
            providerCalls += 1;
            return { content: 'unexpected' };
          },
          chatStream: async () => {
            providerCalls += 1;
            return { content: 'unexpected' };
          },
        } as any,
        toolManager: {
          getToolCount: () => 0,
        } as any,
        skillManager: {
          loadSkills: async () => undefined,
          getAllSkills: () => [],
        } as any,
      },
      channelCanary: {
        challenge: 'exact-canary-challenge',
        acknowledgement: 'exact-canary-ack',
        onVerified: evidence => {
          verified = evidence;
        },
      },
    });

    await bot.start();
    const handler = dispatcher.eventMap?.['im.message.receive_v1']
      || dispatcher.eventHandles?.['im.message.receive_v1'];
    if (handler) {
      await handler(feishuEvent('unrelated message', 'om_unrelated'));
      await handler(feishuEvent('exact-canary-challenge'));
    } else {
      await (bot as any).onMessage(feishuEvent('unrelated message', 'om_unrelated'));
      await (bot as any).onMessage(feishuEvent('exact-canary-challenge'));
    }
    await bot.destroy();

    assert.strictEqual(providerCalls, 0);
    assert.deepStrictEqual(sent, [{ chatId: 'oc_canary', text: 'exact-canary-ack' }]);
    assert.strictEqual(verified.messageId, 'om_canary');
    assert.strictEqual(verified.senderId, 'ou_canary');
    assert.strictEqual(closed, true);
  });
});

function feishuEvent(text: string, messageId = 'om_canary'): any {
  return {
    sender: {
      sender_id: {
        open_id: 'ou_canary',
      },
    },
    message: {
      message_id: messageId,
      chat_id: 'oc_canary',
      chat_type: 'p2p',
      message_type: 'text',
      content: JSON.stringify({ text }),
    },
  };
}
