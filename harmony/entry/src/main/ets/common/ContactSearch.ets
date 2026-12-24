import { ContactItem, EmailItem } from '../model/LinenModels';

class PinyinGroup {
  initial: string = '';
  chars: string = '';

  constructor(initial: string, chars: string) {
    this.initial = initial;
    this.chars = chars;
  }
}

class ParsedAddress {
  name: string = '';
  email: string = '';

  constructor(name: string, email: string) {
    this.name = name;
    this.email = email;
  }
}

class CandidateEntry {
  contact: ContactItem;
  isDirectory: boolean = false;
  orderIndex: number = 0;
  score: number = 0;

  constructor(contact: ContactItem, isDirectory: boolean, orderIndex: number) {
    this.contact = contact;
    this.isDirectory = isDirectory;
    this.orderIndex = orderIndex;
  }
}

const PINYIN_GROUPS: PinyinGroup[] = [
  new PinyinGroup('a', '阿安艾敖昂奥爱'),
  new PinyinGroup('b', '白毕包柏薄鲍边卞班博报版部编彬斌冰波伯宝保'),
  new PinyinGroup('c', '陈蔡曹崔程常柴车畅池迟楚丛岑昌成承晨诚川春聪财采仓测创策传茶'),
  new PinyinGroup('d', '邓丁董杜戴段窦党刁邸东冬德达大单丹道典电端动队导订度'),
  new PinyinGroup('e', '鄂恩尔'),
  new PinyinGroup('f', '冯傅范方樊费封房伏符方飞芳丰福风法服发分房府'),
  new PinyinGroup('g', '郭高顾龚耿关谷甘古苟盖官桂巩葛刚光国广贵工公馆购管规歌'),
  new PinyinGroup('h', '黄胡何韩侯郝贺洪霍华花和浩涵海宏豪辉慧华红鸿河湖会合户画化'),
  new PinyinGroup('j', '贾蒋姜金江季纪靳景简焦吉姬鞠荆计敬佳嘉俊杰健建京晶锦静娟技检件集计'),
  new PinyinGroup('k', '孔康柯匡寇凯科克客开空刊款'),
  new PinyinGroup('l', '刘李林罗梁吕卢陆廖黎赖兰柳路凌娄廉郎连冷蓝乐栗蔺林岚琳蕾莉丽玲灵龙立礼乐力亮联流律录'),
  new PinyinGroup('m', '马毛孟莫梅苗闵穆蒙米明敏美梅茂梦木墨面目媒贸秘'),
  new PinyinGroup('n', '倪牛宁聂南娜宁能内网'),
  new PinyinGroup('o', '欧鸥'),
  new PinyinGroup('p', '彭潘庞裴平萍品排评票培'),
  new PinyinGroup('q', '钱秦邱乔齐祁戚曲屈全强清青秋泉谦勤庆琪巧群企签权'),
  new PinyinGroup('r', '任阮饶冉荣瑞睿仁然润人研融日'),
  new PinyinGroup('s', '孙宋沈苏石邵史施舒盛申司隋尚商桑沙水山思书素松森胜顺实盛生师事市室社算审设商书数'),
  new PinyinGroup('t', '唐田谭汤陶童涂滕谈佟台婷天涛腾通同团图统推投'),
  new PinyinGroup('w', '王吴魏汪武万温韦伍卫文翁邬巫婉微维伟威文雯薇万网物务维'),
  new PinyinGroup('x', '徐谢许薛夏肖萧熊向邢辛项席奚习胥曦轩欣雪秀霞晓翔祥信新星兴心行学宣校信项协'),
  new PinyinGroup('y', '杨于余叶阎姚尹易殷严俞尤岳游阳郁喻燕晏颜银扬远云雅艳颖怡悦阳宇彦毅勇优艺印营研邮院业运'),
  new PinyinGroup('z', '张赵周朱郑曾钟邹詹章祝左庄仲竺宗卓甄臧知泽政志智忠中正卓振真珠珍子梓紫哲战账招质资总组作纸')
];

let cachedPinyinMap: Map<string, string> | null = null;

function getPinyinMap(): Map<string, string> {
  if (cachedPinyinMap !== null) {
    return cachedPinyinMap;
  }
  const map: Map<string, string> = new Map<string, string>();
  for (let i = 0; i < PINYIN_GROUPS.length; i++) {
    const group: PinyinGroup = PINYIN_GROUPS[i];
    for (let j = 0; j < group.chars.length; j++) {
      const ch: string = group.chars.charAt(j);
      if (!map.has(ch)) {
        map.set(ch, group.initial);
      }
    }
  }
  cachedPinyinMap = map;
  return map;
}

function isAsciiAlphaNum(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

export function extractPinyinInitials(text: string): string {
  const map: Map<string, string> = getPinyinMap();
  const trimmed: string = text.trim();
  let result: string = '';
  let prevWasSeparator: boolean = true;
  for (let i = 0; i < trimmed.length; i++) {
    const ch: string = trimmed.charAt(i);
    const mapped: string | undefined = map.get(ch);
    if (mapped !== undefined) {
      result += mapped;
      prevWasSeparator = true;
      continue;
    }
    const code: number = trimmed.charCodeAt(i);
    if (isAsciiAlphaNum(code)) {
      if (prevWasSeparator) {
        result += ch.toLowerCase();
      }
      prevWasSeparator = false;
    } else {
      prevWasSeparator = true;
    }
  }
  return result;
}

function normalizeEmailAddress(raw: string): string {
  return raw.trim().toLowerCase();
}

function isLikelyEmail(value: string): boolean {
  const atIndex: number = value.indexOf('@');
  if (atIndex <= 0 || atIndex >= value.length - 1) {
    return false;
  }
  if (value.indexOf(' ') >= 0 || value.indexOf('\t') >= 0) {
    return false;
  }
  const domainPart: string = value.substring(atIndex + 1);
  return domainPart.indexOf('.') > 0;
}

function deriveNameFromEmail(email: string): string {
  const atIndex: number = email.indexOf('@');
  const local: string = atIndex > 0 ? email.substring(0, atIndex) : email;
  return local.length > 0 ? local : email;
}

function cleanDisplayName(raw: string, fallbackEmail: string): string {
  let cleaned: string = raw.trim();
  if (cleaned.length >= 2 &&
    ((cleaned.charAt(0) === '"' && cleaned.charAt(cleaned.length - 1) === '"') ||
      (cleaned.charAt(0) === '\'' && cleaned.charAt(cleaned.length - 1) === '\''))) {
    cleaned = cleaned.substring(1, cleaned.length - 1).trim();
  }
  if (cleaned.length === 0 || cleaned.indexOf('我 →') === 0 || cleaned.indexOf('我->') === 0) {
    return deriveNameFromEmail(fallbackEmail);
  }
  return cleaned;
}

function deriveInitialChar(name: string, email: string): string {
  const source: string = name.trim().length > 0 ? name.trim() : email.trim();
  if (source.length === 0) {
    return '邮';
  }
  return source.substring(0, 1).toUpperCase();
}

function parseAddressHeader(rawHeader: string): ParsedAddress[] {
  const results: ParsedAddress[] = [];
  if (rawHeader.trim().length === 0) {
    return results;
  }
  const normalized: string = rawHeader.replace(/；/g, ',').replace(/;/g, ',').replace(/，/g, ',');
  const tokens: string[] = normalized.split(',');
  for (let i = 0; i < tokens.length; i++) {
    const token: string = tokens[i].trim();
    if (token.length === 0) {
      continue;
    }
    const lt: number = token.indexOf('<');
    const gt: number = token.indexOf('>');
    if (lt >= 0 && gt > lt) {
      const addr: string = token.substring(lt + 1, gt).trim();
      if (isLikelyEmail(addr)) {
        const display: string = cleanDisplayName(token.substring(0, lt), addr);
        results.push(new ParsedAddress(display, addr));
      }
      continue;
    }
    if (isLikelyEmail(token)) {
      results.push(new ParsedAddress(deriveNameFromEmail(token), token));
    }
  }
  return results;
}

function buildSyntheticContact(name: string, email: string, initials: string, lastActive: string): ContactItem {
  const finalName: string = cleanDisplayName(name, email);
  const finalInitials: string = initials.trim().length > 0 ? initials.trim() : deriveInitialChar(finalName, email);
  return new ContactItem({
    id: `recent-${normalizeEmailAddress(email)}`,
    name: finalName,
    role: '往来联系人',
    emailAddress: email.trim(),
    initials: finalInitials,
    group: 'recent',
    groupLabel: '往来联系人',
    starred: false,
    lastActive: lastActive.length > 0 ? lastActive : '近期往来',
    attachments: [],
    threads: []
  });
}

function scoreCandidate(entry: CandidateEntry, queryLower: string): number {
  const contact: ContactItem = entry.contact;
  const nameLower: string = contact.name.trim().toLowerCase();
  const emailLower: string = contact.emailAddress.trim().toLowerCase();
  const atIndex: number = emailLower.indexOf('@');
  const localPart: string = atIndex > 0 ? emailLower.substring(0, atIndex) : emailLower;
  const initials: string = extractPinyinInitials(contact.name);
  const roleLower: string = contact.role.trim().toLowerCase();
  const groupLower: string = contact.groupLabel.trim().toLowerCase();

  let matchScore: number = 0;
  if (nameLower === queryLower) {
    matchScore = Math.max(matchScore, 120);
  } else if (nameLower.indexOf(queryLower) === 0) {
    matchScore = Math.max(matchScore, 100);
  } else if (nameLower.indexOf(queryLower) > 0) {
    matchScore = Math.max(matchScore, 75);
  }

  if (initials.length > 0) {
    if (initials === queryLower) {
      matchScore = Math.max(matchScore, 96);
    } else if (initials.indexOf(queryLower) === 0) {
      matchScore = Math.max(matchScore, 88);
    } else if (initials.indexOf(queryLower) > 0) {
      matchScore = Math.max(matchScore, 58);
    }
  }

  if (localPart === queryLower) {
    matchScore = Math.max(matchScore, 92);
  } else if (localPart.indexOf(queryLower) === 0) {
    matchScore = Math.max(matchScore, 82);
  } else if (localPart.indexOf(queryLower) > 0) {
    matchScore = Math.max(matchScore, 62);
  }

  if (emailLower.indexOf(queryLower) === 0) {
    matchScore = Math.max(matchScore, 72);
  } else if (emailLower.indexOf(queryLower) > 0) {
    matchScore = Math.max(matchScore, 46);
  }

  if (roleLower.indexOf(queryLower) >= 0 || groupLower.indexOf(queryLower) >= 0) {
    matchScore = Math.max(matchScore, 30);
  }

  if (matchScore === 0) {
    return 0;
  }
  if (contact.starred) {
    matchScore += 12;
  }
  if (entry.isDirectory) {
    matchScore += 6;
  }
  return matchScore;
}

export function searchContactsForCompose(
  contacts: ContactItem[],
  emails: EmailItem[],
  query: string,
  excludeEmails: string[],
  limit: number = 6
): ContactItem[] {
  const maxItems: number = limit > 0 ? limit : 6;
  const excluded: Set<string> = new Set<string>();
  for (let i = 0; i < excludeEmails.length; i++) {
    const key: string = normalizeEmailAddress(excludeEmails[i]);
    if (key.length > 0) {
      excluded.add(key);
    }
  }

  const deduped: Map<string, CandidateEntry> = new Map<string, CandidateEntry>();
  let orderCounter: number = 0;

  for (let i = 0; i < contacts.length; i++) {
    const item: ContactItem = contacts[i];
    const key: string = normalizeEmailAddress(item.emailAddress);
    if (!isLikelyEmail(key) || excluded.has(key) || deduped.has(key)) {
      continue;
    }
    deduped.set(key, new CandidateEntry(item, true, orderCounter));
    orderCounter += 1;
  }

  for (let i = 0; i < emails.length; i++) {
    const mail: EmailItem = emails[i];
    const senderKey: string = normalizeEmailAddress(mail.emailAddress);
    if (isLikelyEmail(senderKey) && !excluded.has(senderKey) && !deduped.has(senderKey)) {
      const synthetic: ContactItem = buildSyntheticContact(
        mail.sender,
        mail.emailAddress,
        mail.initials,
        mail.timeLabel
      );
      deduped.set(senderKey, new CandidateEntry(synthetic, false, orderCounter));
      orderCounter += 1;
    }

    const headerAddresses: ParsedAddress[] = parseAddressHeader(mail.to).concat(parseAddressHeader(mail.cc));
    for (let j = 0; j < headerAddresses.length; j++) {
      const parsed: ParsedAddress = headerAddresses[j];
      const addrKey: string = normalizeEmailAddress(parsed.email);
      if (isLikelyEmail(addrKey) && !excluded.has(addrKey) && !deduped.has(addrKey)) {
        const synthetic: ContactItem = buildSyntheticContact(parsed.name, parsed.email, '', mail.timeLabel);
        deduped.set(addrKey, new CandidateEntry(synthetic, false, orderCounter));
        orderCounter += 1;
      }
    }
  }

  const queryLower: string = query.trim().toLowerCase();
  const candidates: CandidateEntry[] = [];
  deduped.forEach((entry: CandidateEntry) => {
    if (queryLower.length === 0) {
      let baseScore: number = 0;
      if (entry.contact.starred) {
        baseScore += 100;
      }
      if (entry.isDirectory) {
        baseScore += 50;
      }
      entry.score = baseScore;
      candidates.push(entry);
    } else {
      const score: number = scoreCandidate(entry, queryLower);
      if (score > 0) {
        entry.score = score;
        candidates.push(entry);
      }
    }
  });

  candidates.sort((a: CandidateEntry, b: CandidateEntry): number => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.orderIndex - b.orderIndex;
  });

  const output: ContactItem[] = [];
  const takeCount: number = Math.min(maxItems, candidates.length);
  for (let i = 0; i < takeCount; i++) {
    output.push(candidates[i].contact);
  }
  return output;
}
