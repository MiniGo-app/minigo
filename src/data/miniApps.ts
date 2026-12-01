import {
  ArrowLeftRight,
  Coins,
  Gamepad2,
  Landmark,
  Sparkles,
  Receipt,
  Vault,
  type LucideIcon,
} from "lucide-react-native";
import type { ImageSourcePropType } from "react-native";

export type MiniAppCategory = "Finance" | "Social" | "Rewards";

export type MiniApp = {
  id: string;
  name: string;
  shortName: string;
  detail: string;
  category: MiniAppCategory;
  developer: string;
  // Shown when there is no image or logo.
  icon: LucideIcon;
  // Partner artwork with padding around its own squircle, scaled up to crop it.
  image?: ImageSourcePropType;
  // The site's own icon, already sized to fill the frame.
  logo?: ImageSourcePropType;
  // Without one the app runs a bundled demo page.
  url?: string;
  // Some sites switch to a WalletConnect-only flow on phones, which MiniGo can't answer. Looking like a desktop
  // browser makes them use the injected Freighter instead.
  desktopMode?: boolean;
  tags: string[];
};

export const miniApps: MiniApp[] = [
  {
    id: "star-mines",
    name: "StarMines",
    shortName: "StarMines",
    detail: "5×5 cosmic minefield: uncover gems & cash out",
    category: "Rewards",
    developer: "StarMines Arcade",
    icon: Sparkles,
    logo: require("../../assets/partners/star-mines.png"),
    url: "https://minigo-star-mines.vercel.app",
    tags: ["game", "arcade", "gems", "minefield", "mines", "rewards", "cashout", "risk", "jackpot", "airdrop"],
  },
  {
    id: "lucky-wheel",
    name: "LuckyWheel",
    shortName: "LuckyWheel",
    detail: "Daily spin & arcade jackpot rewards",
    category: "Rewards",
    developer: "LuckyWheel",
    icon: Sparkles,
    logo: require("../../assets/partners/lucky-wheel.png"),
    url: "https://minigo-lucky-wheel.vercel.app",
    tags: ["game", "spin", "wheel", "rewards", "jackpot", "arcade", "airtime", "points", "prize", "daily"],
  },
  {
    id: "tab-split",
    name: "TabSplit",
    shortName: "TabSplit",
    detail: "Group bill splitting & one-tap payment requests",
    category: "Finance",
    developer: "TabSplit Pay",
    icon: Receipt,
    logo: require("../../assets/partners/tab-split.png"),
    url: "https://minigo-tab-split.vercel.app/",
    tags: ["split", "bills", "pay", "payment", "social", "offramp", "request", "dining", "group", "escrow", "finance"],
  },
  {
    id: "vault-box",
    name: "VaultBox",
    shortName: "VaultBox",
    detail: "Goal savings & time-locked escrow vaults",
    category: "Finance",
    developer: "VaultBox Labs",
    icon: Vault,
    logo: require("../../assets/partners/vault-box.png"),
    url: "https://minigo-vault-box.vercel.app",
    tags: ["vault", "savings", "save", "lock", "timelock", "escrow", "goal", "deposit", "finance", "offramp"],
  },
  {
    id: "flip-master",
    name: "FlipMaster",
    shortName: "FlipMaster",
    detail: "Double-or-nothing 3D coin streak arcade",
    category: "Rewards",
    developer: "FlipMaster Arcade",
    icon: Coins,
    logo: require("../../assets/partners/flip-master.png"),
    url: "https://minigo-flip-master.vercel.app",
    tags: ["game", "coin", "flip", "streak", "arcade", "double", "rewards", "bet", "gamble"],
  },
  {
    id: "chain-duel",
    name: "Chain Duel",
    shortName: "Chain Duel",
    detail: "1v1 skill arcade game with Stellar escrow",
    category: "Rewards",
    developer: "Chain Duel",
    icon: Gamepad2,
    logo: require("../../assets/partners/chain-duel.png"),
    url: "https://chain-duel.vercel.app/",
    tags: ["game", "duel", "arcade", "pvp", "1v1", "multiplayer", "escrow", "skill", "bet", "rewards"],
  },
  {
    id: "lcrd-escrow",
    name: "LCRD Escrow",
    shortName: "LCRD",
    detail: "Collateral escrow & credit testing on testnet",
    category: "Finance",
    developer: "LCRD Finance",
    icon: Landmark,
    logo: require("../../assets/partners/lcrd.png"),
    url: "https://stellar.lcrd.fi/test-escrow.html",
    tags: ["escrow", "swap", "lending", "credit", "collateral", "finance", "defi", "borrow", "loan"],
  },
  {
    id: "blend",
    name: "Blend",
    shortName: "Blend",
    detail: "Lend, borrow & backstop pools on Stellar",
    category: "Finance",
    developer: "Blend Capital",
    icon: Landmark,
    logo: require("../../assets/partners/blend.png"),
    url: "https://testnet.blend.capital",
    desktopMode: true,
    tags: ["blend", "lend", "borrow", "lending", "pool", "backstop", "yield", "defi", "finance", "blnd"],
  },
  {
    id: "aquarius",
    name: "Aquarius",
    shortName: "Aqua",
    detail: "Swap XLM, AQUA & Stellar assets on AMM pools",
    category: "Finance",
    developer: "Aquarius",
    icon: ArrowLeftRight,
    logo: require("../../assets/partners/aquarius.png"),
    url: "https://testnet.aqua.network/swap/native/AQUA:GAHPYWLK6YRN7CVYZOO4H3VDRZ7PVF5UJGLZCSPAEIKJE2XSWF5LAGER/",
    desktopMode: true,
    tags: ["aqua", "aquarius", "swap", "dex", "amm", "trade", "exchange", "xlm", "liquidity", "defi", "finance"],
  },
];

export const featuredAppId = "blend";
export const recentAppIds = ["blend", "aquarius", "lcrd-escrow", "chain-duel"];

export function getMiniApp(id: string | undefined) {
  return miniApps.find((app) => app.id === id);
}

export function getMiniApps(ids: string[]) {
  return ids.map(getMiniApp).filter((app): app is MiniApp => Boolean(app));
}

