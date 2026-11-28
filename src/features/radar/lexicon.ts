/**
 * Bilingual product-concept lexicon. One table drives four things:
 *  1. query translation (English search → Chinese keyword for zh-only stores),
 *  2. cross-language matching (an English and a Chinese listing for the same
 *     product share concept keys even though they share no characters),
 *  3. product-fit traits (problem-solving, demonstrable, giftable, …),
 *  4. logistics / compliance risk (battery, liquid, fragile, bulky, sizing, …).
 *
 * Row format: key | kind | english synonyms | chinese synonyms | weight class | traits | risks
 *   An English synonym may carry its own translation as `phrase=中文`; otherwise the first Chinese synonym is used.
 *   kind:   t = product type (the noun that defines the product), a = attribute (modifier)
 *   weight: l = light (<0.3kg), m = medium, h = heavy (>1.5kg), b = bulky / oversized
 *   traits: p problem-solving, w wow/demonstrable, g giftable, n evergreen passion niche, c consumable/repeat
 *   risks:  bat battery, liq liquid/powder, fra fragile, siz sizing/returns, reg regulated, sea seasonal, ele mains-electrical
 */
const TABLE = `
phone-holder|t|phone holder,phone mount,phone stand=懒人支架,car mount=车载支架,mobile holder|手机支架,车载支架,懒人支架|l|p|
phone-case|t|phone case,iphone case,mobile case,phone cover|手机壳,保护壳|l|g|
screen-protector|t|screen protector,tempered glass film|钢化膜,手机膜|l|p|
charger|t|charger,charging cable=数据线,usb cable=数据线,fast charger=快充充电器,charging station|充电器,数据线,充电线,快充|l|p|ele
power-bank|t|power bank,portable charger|充电宝,移动电源|m|p|bat
wireless-charger|t|wireless charger,magsafe charger|无线充,无线充电器|l|pw|ele
earbuds|t|earbuds=蓝牙耳机,earphones,headphones=头戴式耳机,headset,tws|耳机,蓝牙耳机|l|gw|bat
smartwatch|t|smart watch,smartwatch,fitness tracker=智能手环,smart band=智能手环|智能手表,手环|l|gw|bat
speaker|t|bluetooth speaker,speaker|音箱,蓝牙音箱|m|gw|bat
projector|t|projector,mini projector|投影仪|h|w|ele
camera|t|camera,dash cam=行车记录仪,security camera=监控摄像头,webcam|摄像头,行车记录仪,监控|m|p|ele
led-light|t|led light,led strip=LED灯带,night light=小夜灯,lamp=台灯,light strip=灯带,sunset lamp=落日灯,fairy lights=氛围灯|灯带,小夜灯,台灯,氛围灯,落日灯,LED灯|l|w|ele
flashlight|t|flashlight,torch,headlamp=头灯|手电筒,头灯|l|p|bat
fan|t|fan,neck fan=挂脖风扇,handheld fan=手持风扇,mini fan=迷你风扇|风扇,挂脖风扇,手持风扇|l|p|bat,sea
humidifier|t|humidifier,diffuser=香薰机,aroma diffuser=香薰机|加湿器,香薰机|m|w|ele
vacuum|t|vacuum cleaner,handheld vacuum=手持吸尘器,car vacuum=车载吸尘器|吸尘器,车载吸尘器|m|p|bat
massager|t|massager,massage gun=筋膜枪,neck massager=颈椎按摩仪,eye massager=眼部按摩仪,scalp massager=头皮按摩器|按摩器,按摩枪,颈椎按摩|m|pg|bat
hair-tool|t|hair straightener,curling iron=卷发棒,hair dryer=吹风机,hair curler=卷发器,hot comb|直发器,卷发棒,吹风机,卷发器|m|g|ele
hair-accessory|t|hair clip,claw clip=抓夹,scrunchie=发圈,headband=发箍,hair band=发箍|发夹,抓夹,发圈,发箍|l|g|
makeup-tool|t|makeup brush,beauty blender=美妆蛋,makeup sponge=美妆蛋,eyelash curler=睫毛夹|化妆刷,美妆蛋,睫毛夹|l|g|
false-lashes|t|false eyelashes,eyelash extension,lashes|假睫毛|l|c|
nail|t|nail art,press on nails=穿戴甲,nail polish=指甲油,nail sticker=美甲贴,gel polish=甲油胶|美甲,穿戴甲,指甲油,美甲贴|l|cg|liq
skincare|t|serum,face cream,face mask,skincare,lotion|精华,面霜,面膜,护肤,乳液|l|c|liq,reg
skincare-tool|t|facial cleansing brush,gua sha=刮痧板,face roller=美容滚轮,ice roller=冰敷滚轮,blackhead remover=黑头仪|洁面仪,刮痧板,滚轮,黑头仪|l|pw|
perfume|t|perfume,fragrance|香水|l|g|liq,fra
jewelry|t|necklace,bracelet=手链,earrings=耳环,ring=戒指,jewelry,pendant=吊坠,anklet=脚链|项链,手链,耳环,戒指,饰品,首饰,吊坠|l|g|
watch|t|watch,wristwatch,quartz watch|手表,腕表|l|g|
sunglasses|t|sunglasses,glasses,eyewear|太阳镜,墨镜,眼镜|l|g|
bag|t|bag,handbag=手提包,tote bag=托特包,backpack=背包,crossbody bag=斜挎包,shoulder bag=单肩包,purse=钱包|包,手提包,托特包,背包,斜挎包,单肩包,钱包|m|g|
wallet|t|wallet,card holder|钱包,卡包|l|g|
luggage|t|luggage,suitcase,travel bag|行李箱,旅行箱|b||
dress|t|dress,maxi dress=长裙,mini dress=短裙,midi dress|连衣裙,长裙,短裙,裙子|l||siz
skirt|t|skirt|半身裙|l||siz
top|t|t shirt,tshirt,tee,blouse=衬衫,shirt=衬衫,top,tank top=吊带背心,crop top=短款上衣|T恤,衬衫,上衣,吊带,背心|l||siz
hoodie|t|hoodie,sweatshirt,sweater=毛衣,cardigan=开衫,knitwear=针织衫|卫衣,毛衣,开衫,针织衫|m||siz
jacket|t|jacket,coat=大衣,puffer=羽绒服,down jacket=羽绒服,blazer=西装外套|外套,夹克,羽绒服,大衣,西装|m||siz
pants|t|pants,jeans=牛仔裤,trousers,leggings=打底裤,shorts=短裤,joggers=运动裤|裤子,牛仔裤,长裤,打底裤,短裤,运动裤|l||siz
activewear|t|yoga pants,sports bra=运动内衣,gym set=健身服,activewear,yoga set=瑜伽服|瑜伽裤,运动内衣,瑜伽服,健身服|l|n|siz
underwear|t|underwear,bra=文胸,lingerie=内衣,shapewear=塑身衣,briefs=内裤|内衣,文胸,内裤,塑身衣|l|c|siz
swimwear|t|swimsuit,bikini,swimwear|泳衣,比基尼|l||siz,sea
socks|t|socks,stockings,tights|袜子,丝袜,连裤袜|l|c|
kids-clothing|t|kids clothes,baby clothes,romper,children clothing|童装,婴儿服,连体衣|l|g|siz
sneakers|t|sneakers,running shoes,trainers,sports shoes|运动鞋,跑鞋,板鞋,休闲鞋|m||siz
sandals|t|sandals,slippers=拖鞋,flip flops=人字拖,slides=拖鞋|凉鞋,拖鞋,人字拖|m||siz,sea
boots|t|boots,ankle boots=短靴,snow boots=雪地靴|靴子,短靴,雪地靴,马丁靴|m||siz,sea
heels|t|heels,high heels,pumps=单鞋,stilettos|高跟鞋,单鞋|m||siz
shoes|t|shoes,loafers=乐福鞋,flats=平底鞋|鞋,女鞋,男鞋,乐福鞋,平底鞋|m||siz
hat|t|hat,cap=棒球帽,beanie=毛线帽,baseball cap=棒球帽,bucket hat=渔夫帽|帽子,棒球帽,毛线帽,渔夫帽|l||
scarf|t|scarf,shawl|围巾,披肩|l|g|sea
pet-toy|t|pet toy,dog toy=狗玩具,cat toy=猫玩具,chew toy=磨牙玩具,cat teaser=逗猫棒|宠物玩具,狗玩具,猫玩具,逗猫棒|l|nwg|
pet-grooming|t|pet brush,pet hair remover=除毛器,grooming glove=撸猫手套,lint roller=粘毛器,pet comb=宠物梳|宠物梳,除毛器,撸猫手套,粘毛器,宠物梳|l|np|
pet-bowl|t|pet bowl,pet feeder=自动喂食器,water fountain=宠物饮水机,slow feeder=慢食碗|宠物碗,喂食器,饮水机,慢食碗|m|np|
pet-bed|t|pet bed,dog bed=狗窝,cat bed=猫窝,cat tree=猫爬架|宠物窝,狗窝,猫窝,猫爬架|b|n|
pet-accessory|t|dog leash,harness=胸背带,dog collar=项圈,pet carrier=宠物包|牵引绳,胸背带,项圈,宠物包|l|n|
baby-care|t|baby bottle,pacifier,teether,baby carrier,diaper bag|奶瓶,安抚奶嘴,牙胶,背带,妈咪包|l|nc|reg
toy|t|toy,fidget toy=解压玩具,plush toy=毛绒玩具,building blocks=积木,puzzle=拼图,stress ball=捏捏乐,squishy=捏捏乐|玩具,解压玩具,毛绒玩具,积木,拼图,捏捏乐|l|gw|
rc-toy|t|rc car,drone=无人机,remote control car|遥控车,无人机,遥控|m|gw|bat
kitchen-gadget|t|kitchen gadget,vegetable chopper=切菜器,peeler=削皮器,garlic press=压蒜器,slicer=切片器,grater=擦丝器,can opener=开罐器|厨房小工具,切菜器,削皮器,压蒜器,切片器,擦丝器,开罐器|l|pw|
cookware|t|pan,pot=锅,cookware,frying pan=平底锅,wok=炒锅|锅,炒锅,平底锅,厨具|h||
kitchen-storage|t|food container,storage container,spice rack=调料架,lunch box=饭盒,bento box=便当盒|保鲜盒,收纳盒,调料架,饭盒,便当盒|m|p|
drinkware|t|water bottle,tumbler=保温杯,mug=马克杯,cup,thermos=保温杯,coffee cup=咖啡杯|水杯,保温杯,杯子,马克杯,咖啡杯|m|g|
glassware|t|glass,wine glass,ceramic mug|玻璃杯,酒杯,陶瓷杯|m||fra
home-organizer|t|organizer,storage box=收纳盒,storage bag=收纳袋,drawer organizer=抽屉收纳,hanger=衣架,closet organizer=衣柜收纳|收纳,收纳盒,收纳袋,抽屉收纳,衣架,置物架|m|p|
cleaning-tool|t|cleaning brush,mop=拖把,sponge=海绵,squeegee=刮水器,scrubber=百洁布,duster=掸子,cleaning cloth=抹布|清洁刷,拖把,海绵,刮水器,百洁布,掸子,抹布|l|pc|
bathroom|t|shower head=花洒,soap dispenser=皂液器,toothbrush holder=牙刷架,bath mat=地垫,towel=毛巾|花洒,皂液器,牙刷架,地垫,毛巾|m|p|
home-decor|t|wall art,vase=花瓶,artificial flower=仿真花,decor,candle=蜡烛,photo frame=相框,mirror=镜子,wall sticker=墙贴|挂画,花瓶,仿真花,装饰,摆件,蜡烛,相框,镜子,墙贴|m|g|fra
textile|t|blanket,pillow=枕头,cushion=抱枕,bedding=床品,curtain=窗帘,table runner=桌旗,rug=地毯|毯子,枕头,抱枕,床品,窗帘,桌旗,地毯|m|g|
furniture|t|chair,table,desk,sofa,cabinet,shelf,bed frame|椅子,桌子,书桌,沙发,柜子,货架,床架|b||
garden|t|garden tool,plant pot=花盆,planter=花盆,watering can=洒水壶,solar light=太阳能灯,garden hose=水管|园艺工具,花盆,洒水壶,太阳能灯,水管|m|n|sea
tool|t|tool kit,screwdriver,drill,wrench,pliers,measuring tape,tool set|工具箱,螺丝刀,电钻,扳手,钳子,卷尺,工具套装|h|p|
car-accessory|t|car accessory,car organizer=车载收纳,seat cover=座套,steering wheel cover=方向盘套,car air freshener=车载香薰,car seat cushion=汽车坐垫|汽车用品,车载收纳,座套,方向盘套,车载香薰,汽车坐垫|m|pn|
car-electronics|t|car charger,tire inflator=车载打气泵,car jump starter=应急启动电源,car fm transmitter=车载蓝牙|车充,打气泵,应急启动电源,车载蓝牙|m|p|bat
bike|t|bike accessory,bike light,bicycle|自行车配件,车灯,自行车|m|n|
fitness|t|resistance band,yoga mat=瑜伽垫,dumbbell=哑铃,jump rope=跳绳,fitness equipment,ab roller=健腹轮,kettlebell=壶铃|弹力带,瑜伽垫,哑铃,跳绳,健身器材,健腹轮,壶铃|m|nw|
outdoor|t|camping,tent=帐篷,hammock=吊床,camping light=露营灯,sleeping bag=睡袋,picnic mat=野餐垫|露营,帐篷,吊床,露营灯,睡袋,野餐垫|m|n|sea
sports|t|ball,racket,golf,fishing,fishing lure,swimming goggles|球,球拍,高尔夫,钓鱼,路亚,泳镜|m|n|
stationery|t|notebook,pen=笔,sticker=贴纸,planner=手账本,stationery,washi tape=和纸胶带|笔记本,笔,贴纸,手账,文具,胶带|l|gc|
office|t|desk organizer,laptop stand=笔记本支架,mouse pad=鼠标垫,keyboard=键盘,mouse=鼠标,monitor stand=显示器支架|桌面收纳,笔记本支架,鼠标垫,键盘,鼠标,显示器支架|m|p|
party|t|party supplies,balloon=气球,party decoration,gift box=礼盒,gift bag=礼品袋,wrapping paper=包装纸|派对用品,气球,派对装饰,礼盒,礼品袋,包装纸|l|gc|sea
christmas|t|christmas,halloween,easter|圣诞,万圣节,复活节|m|g|sea
umbrella|t|umbrella|雨伞,遮阳伞|m|p|
medical|t|thermometer,blood pressure,pulse oximeter,mask,first aid|体温计,血压计,血氧仪,口罩,急救|l|p|reg
e-cig|t|vape,e cigarette,hookah|电子烟,烟弹|l||reg,bat,liq
weapon|t|knife,dagger,stun gun,pepper spray,crossbow,taser|刀,匕首,电击,防狼喷雾,弩|l||reg
magnetic|a|magnetic,magsafe,magnet|磁吸,磁性|||w|
wireless|a|wireless,bluetooth|无线,蓝牙|||
portable|a|portable,mini=迷你,compact,pocket,handheld=手持,travel=旅行|便携,迷你,口袋,手持,旅行|||p|
rechargeable|a|rechargeable,usb rechargeable,cordless|充电,可充电,无线充电|||bat
foldable|a|foldable,folding,collapsible|折叠,可折叠|||p|
adjustable|a|adjustable,360 rotate,rotating,telescopic|可调节,360度,旋转,伸缩|||p|
waterproof|a|waterproof,water resistant|防水|||p|
smart|a|smart,app control,remote control|智能,遥控,app|||w|
led|a|rgb,glow,luminous|发光,夜光,彩光|||w|
silicone|a|silicone|硅胶|||
stainless|a|stainless steel,metal=金属,aluminum=铝合金,zinc alloy=锌合金|不锈钢,金属,铝合金,锌合金|||
wooden|a|wooden,bamboo,wood|木质,竹,实木|||
leather|a|leather,pu leather|皮革,真皮,PU皮|||
cotton|a|cotton,linen|棉,纯棉,亚麻|||
knit|a|knit,knitted|针织|||
denim|a|denim|牛仔|||
self-adhesive|a|self adhesive,no drill=免打孔,punch free=免打孔,suction cup=吸盘,suction=吸盘|免打孔,自粘,吸盘|||p|
anti|a|anti slip,anti theft=防盗,anti fog=防雾,anti lost=防丢,non slip=防滑|防滑,防盗,防雾,防丢|||p|
pain-relief|a|pain relief,back support|缓解疼痛|||p|
eco|a|reusable,eco friendly,biodegradable|可重复使用,环保,可降解|||c|
personalized|a|custom,personalized,customized,logo|定制,个性化|||g|
kids|a|kids,children,baby,toddler|儿童,宝宝,婴儿,幼儿|||n|
women|a|women,ladies,female|女,女士,女款|||
men|a|men,mens,male|男,男士,男款|||
kitchen-appliance|t|blender=榨汁机,juicer=榨汁机,portable blender=便携榨汁杯,air fryer=空气炸锅,coffee maker=咖啡机,kettle=电水壶|榨汁机,榨汁杯,搅拌机,空气炸锅,咖啡机,电水壶|m|w|ele
posture|t|posture corrector=矫姿带,back brace=护腰,knee brace=护膝,wrist brace=护腕|矫姿带,护腰,护膝,护腕|l|p|
`;

export type ConceptKind = 'type' | 'attr';
export type WeightClass = 'light' | 'medium' | 'heavy' | 'bulky';
export type Trait = 'problem' | 'wow' | 'gift' | 'niche' | 'consumable';
export type Risk = 'battery' | 'liquid' | 'fragile' | 'sizing' | 'regulated' | 'seasonal' | 'electrical' | 'bulky' | 'brand';
export type Concept = { key: string; kind: ConceptKind; en: string[]; zh: string[]; /** Phrase-specific translations; otherwise zh[0] is the canonical one. */ pairs: Record<string, string>; weight?: WeightClass; traits: Trait[]; risks: Risk[] };

const WEIGHTS: Record<string, WeightClass> = { l: 'light', m: 'medium', h: 'heavy', b: 'bulky' };
const TRAITS: Record<string, Trait> = { p: 'problem', w: 'wow', g: 'gift', n: 'niche', c: 'consumable' };
const RISKS: Record<string, Risk> = { bat: 'battery', liq: 'liquid', fra: 'fragile', siz: 'sizing', reg: 'regulated', sea: 'seasonal', ele: 'electrical' };

export const CONCEPTS: Concept[] = TABLE.trim().split('\n').map((row) => {
  const [key = '', kind, en = '', zh = '', weight = '', traits = '', risks = ''] = row.split('|');
  return {
    key, kind: kind === 't' ? 'type' : 'attr',
    en: en.split(',').map((term) => term.trim()).filter(Boolean).map((term) => term.split('=')[0]!.trim()),
    // Explicit "english=中文" pairs also count as Chinese synonyms for matching.
    zh: [...new Set([...zh.split(','), ...en.split(',').map((term) => term.split('=')[1] ?? '')].map((term) => term.trim()).filter(Boolean))],
    pairs: Object.fromEntries(en.split(',').filter((term) => term.includes('=')).map((term) => term.split('=').map((part) => part.trim()) as [string, string])),
    ...(WEIGHTS[weight] ? { weight: WEIGHTS[weight] } : {}),
    traits: [...traits].map((code) => TRAITS[code]).filter((trait): trait is Trait => Boolean(trait)),
    risks: risks.split(',').map((code) => RISKS[code.trim()]).filter((risk): risk is Risk => Boolean(risk)),
  };
});
const BY_KEY = new Map(CONCEPTS.map((concept) => [concept.key, concept]));
export function concept(key: string): Concept | undefined { return BY_KEY.get(key); }

/** Brand / IP names: selling unlicensed copies gets stores and ad accounts banned. */
const BRAND_RISK = /\b(?:nike|adidas|gucci|louis vuitton|lv|chanel|dior|prada|rolex|apple logo|airpods|disney|marvel|pokemon|pok[eé]mon|hello kitty|sanrio|barbie|lego|supreme|off-white|balenciaga|yeezy|jordan|stanley|labubu|nfl|nba|harry potter|star wars|minecraft)\b|耐克|阿迪|古驰|香奈儿|迪士尼|漫威|宝可梦|乐高|迪奥/i;
export function hasBrandRisk(text: string): boolean { return BRAND_RISK.test(text); }

const STOPWORDS = new Set('a an and or the for of with to in on by from new hot sale best 2024 2025 2026 2027 wholesale factory supplier china chinese oem odm custom customized high quality cheap price free shipping style fashion pcs piece pieces set lot ad item product products direct manufacturer good stock in-stock'.split(' '));
const CJK = /[㐀-鿿]/;

/** Light English stemmer: plurals only. Enough to make "holders" match "holder". */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('es') && /(?:sh|ch|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function latinWords(text: string): string[] {
  return (text.toLowerCase().normalize('NFKC').match(/[a-z0-9]+/g) ?? []).map(stem);
}

const EN_PHRASES = CONCEPTS.flatMap((item) => item.en.map((phrase) => ({ key: item.key, words: latinWords(phrase).join(' '), zh: item.pairs[phrase] ?? item.zh[0], kind: item.kind }))).sort((a, b) => b.words.length - a.words.length);
const ZH_PHRASES = CONCEPTS.flatMap((item) => item.zh.filter((phrase) => CJK.test(phrase) || phrase.length > 2).map((phrase) => ({ key: item.key, phrase }))).sort((a, b) => b.phrase.length - a.phrase.length);

export type TitleAnalysis = {
  /** The product type: the longest-matched type concept. */
  type?: string;
  /** Attribute concepts (magnetic, foldable, …). */
  attrs: string[];
  /** Language-specific tokens left after concept matching: English words or CJK bigrams. */
  tokens: string[];
  language: 'en' | 'zh';
};

/**
 * Maps a title onto concepts. Phrases are matched longest-first and consumed,
 * so "phone holder" is not also counted as "holder" elsewhere.
 */
export function analyzeTitle(title: string): TitleAnalysis {
  const cjkCount = [...title].filter((char) => CJK.test(char)).length;
  const language: 'en' | 'zh' = cjkCount >= 2 ? 'zh' : 'en';
  const found: Array<{ key: string; length: number; at: number }> = [];
  let latin = ` ${latinWords(title).join(' ')} `;
  for (const { key, words } of EN_PHRASES) {
    const at = latin.indexOf(` ${words} `);
    if (at < 0 || !words) continue;
    found.push({ key, length: words.length, at });
    latin = `${latin.slice(0, at)} ${' '.repeat(words.length)} ${latin.slice(at + words.length + 2)}`;
  }
  let cjk = title;
  for (const { key, phrase } of ZH_PHRASES) {
    const at = cjk.indexOf(phrase);
    if (at < 0) continue;
    found.push({ key, length: phrase.length * 3, at: at + 10_000 });
    cjk = `${cjk.slice(0, at)}${'　'.repeat(phrase.length)}${cjk.slice(at + phrase.length)}`;
  }
  // Head noun: English titles name the product first ("Phone Case with Holder"); Chinese puts it last ("针织毛衣连衣裙" is a dress).
  // Matches come from two passes, so position is compared within the title's main script.
  const types = found.filter((entry) => BY_KEY.get(entry.key)?.kind === 'type' && (language === 'zh') === entry.at >= 10_000);
  const typePool = types.length ? types : found.filter((entry) => BY_KEY.get(entry.key)?.kind === 'type');
  typePool.sort((a, b) => language === 'zh' ? b.at - a.at || b.length - a.length : a.at - b.at || b.length - a.length);
  const attrs = [...new Set(found.filter((entry) => BY_KEY.get(entry.key)?.kind === 'attr').map((entry) => entry.key))].sort();
  const words = latin.split(/\s+/).filter((word) => word.length >= 2 && !STOPWORDS.has(word) && !/^\d+$/.test(word));
  const runs = cjk.match(/[㐀-鿿]+/g) ?? [];
  const bigrams = runs.flatMap((run) => run.length === 1 ? [] : [...run].slice(0, -1).map((char, index) => char + run[index + 1]));
  return { ...(typePool[0] ? { type: typePool[0].key } : {}), attrs, tokens: [...new Set(language === 'zh' ? bigrams : words)], language };
}

/**
 * Translates an English search into a Chinese keyword using the lexicon.
 * Returns undefined when no concept is recognised; the user then supplies one.
 */
export function suggestChineseQuery(english: string): string | undefined {
  // Translate the phrase that actually matched (explicit pair), falling back to the concept's canonical term.
  let text = ` ${latinWords(english).join(' ')} `;
  const hits: Array<{ at: number; kind: ConceptKind; zh: string }> = [];
  for (const { key, words, zh, kind } of EN_PHRASES) {
    if (key === 'women' || key === 'men' || !words || !zh) continue;
    const at = text.indexOf(` ${words} `);
    if (at < 0) continue;
    hits.push({ at, kind, zh });
    text = `${text.slice(0, at)} ${' '.repeat(words.length)} ${text.slice(at + words.length + 2)}`;
  }
  if (!hits.length) return undefined;
  // Chinese puts modifiers before the head noun: attributes first, then the product type.
  return [...hits.filter((hit) => hit.kind === 'attr'), ...hits.filter((hit) => hit.kind === 'type')].map((hit) => hit.zh).join('');
}
