import { Logger } from '../utils/logger';
import { startCommandSupport, stopCommandSupport } from '../bootstrap/command-support';
import { ConfigManager } from '../utils/config';
import { FeishuBot } from '../feishu';
import { FeishuConfig } from '../feishu/types';
import { GracefulShutdown } from '../utils/graceful-shutdown';

/**
 * CLI 命令：xiaoba feishu
 * 启动飞书机器人长连接服务
 */
export async function feishuCommand(): Promise<void> {
  const config = ConfigManager.getConfig();

  // 从环境变量或配置文件读取飞书凭据
  const appId = process.env.FEISHU_APP_ID || config.feishu?.appId;
  const appSecret = process.env.FEISHU_APP_SECRET || config.feishu?.appSecret;
  const domain = process.env.FEISHU_DOMAIN === 'lark' ? 'lark' : config.feishu?.domain;
  const botOpenId = process.env.FEISHU_BOT_OPEN_ID || config.feishu?.botOpenId;
  const botAliases = (
    process.env.FEISHU_BOT_ALIASES
    || (config.feishu?.botAliases ? config.feishu.botAliases.join(',') : '小八,xiaoba')
  )
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

  if (!appId || !appSecret) {
    Logger.error('飞书配置缺失。请设置环境变量 FEISHU_APP_ID 和 FEISHU_APP_SECRET，');
    Logger.error('或在 ~/.xiaoba/config.json 中配置 feishu.appId 和 feishu.appSecret。');
    process.exit(1);
  }

  const feishuConfig: FeishuConfig = {
    appId,
    appSecret,
    domain,
    sessionTTL: config.feishu?.sessionTTL,
    botOpenId,
    botAliases,
  };

  // Bot Bridge 配置
  const bridgePort = parseInt(process.env.BOT_BRIDGE_PORT || '0', 10);
  const bridgeName = process.env.BOT_BRIDGE_NAME || '';
  const peersRaw = process.env.BOT_PEERS || '';
  if (bridgePort && bridgeName) {
    const peers = peersRaw
      .split(',')
      .map(p => p.trim())
      .filter(Boolean)
      .map(p => {
        const [name, url] = p.split(':http');
        return { name, url: `http${url}` };
      });
    feishuConfig.bridge = { port: bridgePort, name: bridgeName, peers };
    Logger.info(`Bot Bridge 配置: ${bridgeName} :${bridgePort}, peers: ${peers.map(p => p.name).join(', ')}`);
  }

  const bot = new FeishuBot(feishuConfig);

  GracefulShutdown.addHandler('feishu-command', async () => {
    await stopCommandSupport();
    await bot.destroy();
  });

  await bot.start();
  await startCommandSupport();
}
