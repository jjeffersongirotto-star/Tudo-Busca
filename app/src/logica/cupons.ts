/** Cupons: categoria, escopo (vale para o produto?), compra mínima, desconto e preço estimado. Porte fiel do cupons-dell.html. */
import type { Cupom, Produto } from './tipos';
import { SECOES, secaoDe, itemCfg, type SecaoCfg } from './secoes';
import { reais, numBR } from './formato';

export const CATS_CUPOM = ['Computadores', 'Games', 'Informática', 'Loja toda', 'Produtos selecionados', 'Geral', 'Outros produtos'];
export const OPCOES_CAT_CUPOM: [string, string][] = [['', 'Todos'], ['Computadores', '💻 Computadores'], ['Games', '🎮 Games'], ['Informática', '🖱️ Informática'],
  ['Loja toda', '🏬 Loja toda'], ['Geral', '🏷️ Geral (não cita produto)'], ['Produtos selecionados', '📦 Produtos selecionados'], ['Outros produtos', 'Outros produtos']];
export const LIMITE_CUPONS = 50;
export const lojaDoCupom = (c: Cupom) => c.loja || 'Dell.com';

/** Categoria do cupom: a que veio da coleta; nos cupons antigos, deduzida do texto. */
export function catCupom(c: Cupom): string {
  if (CATS_CUPOM.includes(c.categoria || '')) return c.categoria!;
  const t = ((c.descricao || '') + ' ' + (c.categoria || '')).toLowerCase();
  if (/\bps\s?[2345]\b|playstation|dual\s?sense|xbox|nintendo|\bswitch\b|\bconsoles?\b|video\s?games?|\bgames?\b|gamepad|joystick|\bgta\b/.test(t)) return 'Games';
  if (/notebook|laptop|computador|\bpcs?\b|desktop|macbook|all.in.one|alienware|inspiron|xps|latitude|vostro/.test(t)) return 'Computadores';
  if (/monitor|placa|mem[oó]ria|ssd|impressora|mouse|teclado|acess[oó]rio|perif[eé]ric|gamer|tablet|servidor/.test(t)) return 'Informática';
  if (/todo o site|site todo|loja toda|primeiro pedido|primeira compra|todo/.test(t)) return 'Loja toda';
  return 'Outros produtos';
}

/** Loja cujos cupons valem para o produto (Zoom/Buscapé → o vendedor real). */
export const lojaCupomDe = (n: Produto) => /^Zoom\/Buscap/.test(n.loja || '') ? (n.vendedor || '') : (n.loja || 'Dell.com');

export interface ContextoCupons { nome: string; secao: SecaoCfg; lojas: Set<string>; pesos: Record<string, number>; cupom: RegExp | null | undefined }
export const pesoCupom = (c: Cupom, ctx: ContextoCupons) =>
  (ctx.pesos[catCupom(c)] || 0) + (ctx.cupom && (ctx.pesos[catCupom(c)] || 0) > 0 && ctx.cupom.test(c.descricao || '') ? 2 : 0);

export const PALAVRAS_SECAO: Record<string, RegExp> = {
  games: /controle|dual\s?sense|\bps\s?5\b|playstation|console|videogame|\bgames?\b|\bjogos?\b|gamer/,
  computadores: /notebook|laptop|computador|\bpcs?\b|desktop|macbook|all.in.one/,
  pecas: /placa|mem[oó]ria|\bssd\b|\bhd\b|monitor|mouse|teclado|headset|processador|\bfonte\b|perif[eé]ric|inform[aá]tica|hardware|pe[cç]as|componentes/,
};
const PALAVRAS_OUTRAS = /moda|roupa|vestu[aá]rio|cal[cç]ado|t[eê]nis|beleza|cosm[eé]tic|perfum|maquiagem|supermercado|mercado\b|bebida|vinho|m[oó]ve(?:l|is)|decora|\bcasa\b|cozinha|eletrodom|pneu|automotiv|\bpet\b|brinquedo|livro|farm[aá]cia|suplement|celular|smartphone|iphone|smart\s?tv|\btvs?\b|monitor|impressora|notebook|computador|\bpcs?\b|\bgames?\b|console|ar.condicionado|geladeira|fog[aã]o|ferrament|jardim|joias|rel[oó]gio|reforma|higiene|sa[uú]de|cuidados|bikes?|looks?|salgadinho|chocolate|biscoito|tabletes?\b|trident|halls|bala\b|papelaria|colch|sof[aá]s?\b|esteira|bebê|beb[eê]s|\bleve\s+\d|cada\s+unidade/;
const CAT_TXT: [string, RegExp][] = [
  ['Games', /\bps\s?[2345]\b|playstation|dual\s?sense|xbox|nintendo|\bswitch\b|\bconsoles?\b|video\s?games?|\bgames?\b|\bjogos?\b|gamepad|joystick|\bgta\b|gamer/],
  ['Computadores', /notebook|laptop|computador|\bpcs?\b|desktop|macbook|all.in.one|chromebook|ultrabook|alienware|ideapad|vivobook|\bcpu\b/],
  ['Informática', /monitor|placa|mem[oó]ria|\bssd\b|\bhd\b|impressora|multifuncional|mouse|teclado|headset|\bfones?\b|webcam|roteador|perif[eé]ric|processador|tablet|inform[aá]tica|tecnologia|eletr[oô]nicos?|\btvs?\b|smartphone|celular|iphone|scanner|microfone|starlink|antena/],
  ['Outros produtos', PALAVRAS_OUTRAS],
];
const SELECAO = /selecionad|participantes|espec[ií]fic|sele[cç][aã]o|da lista|na lista|do link|no link|listad|eleg[ií]ve|da campanha|indicad|com a tag|da promo[cç][aã]o/;
const GENERICAS = new Set(('compra compras pedido pedidos carrinho site app aplicativo todo toda todos todas tudo seu sua seus suas loja lojas primeira primeiro qualquer esquenta black oferta ofertas '
  + 'página pagina link cupom cupons voucher vouchers código codigo valor dia hoje diversas várias varias nossa nossos produto produtos item itens mercadorias artigos categorias seleção selecao lista '
  + 'campanha promoção promocao semana período periodo tempo estoque checkout finalização pagamento pix boleto cartão cartao frete entrega entregas novo novos nova novas cliente clientes usuário usuários '
  + 'usuario usuarios membro membros desconto descontos economia economizar até ate uso validade regras condições condicoes cashback vantagens carrinho valor sonhos méliuz meliuz conta '
  + 'shopee kabum amazon magalu magazine luiza aliexpress fast shop temu mercado livre americanas casas bahia ponto extra carrefour webcontinental ibyte pichau terabyte submarino shoptime '
  + 'participantes participante selecionados selecionadas selecionado elegíveis especial especiais categoria abatimento finalizar vendedores canais vitrine preço preco etapa momento tag terceiros matéria curadoria hora pagar resumo vantagem vantagens fechar benefícios busca identificação achados com cadastro longa alta ponta alto modelos atualização fechamento estreia sacola total configurações parceiro antecipa máximo conteúdo carrinho. '
  + 'off outubro novembro dezembro madrugada noite manhã tarde fim prime vendidos vendido elegíveis compras. oferta. a o as os um uma').split(' '));

/** Memória por cupom (o mesmo cupom é avaliado para centenas de produtos: o que só depende do cupom é calculado uma vez). */
const memos = new Map<string, WeakMap<object, unknown>>();
function porCupom<T>(nome: string, c: Cupom, f: () => T): T {
  let m = memos.get(nome);
  if (!m) memos.set(nome, m = new WeakMap());
  if (m.has(c)) return m.get(c) as T;
  const v = f();
  m.set(c, v);
  return v;
}

export const TEXTO_CUPOM = (c: Cupom) => porCupom('texto', c, () => textoCupom(c));

/** Data de validade do cupom (fim do dia), do campo "validade" ou do texto ("válido até 30/11", "até 04/12/2026").
 *  Sem ano: o deste ano; se isso cair mais de 2 meses atrás, é do ano que vem (cupom de dezembro visto em janeiro…). */
export function validadeCupom(c: Cupom, hoje = new Date()): Date | null {
  return porCupom('validade', c, () => {
    // "não confirmada… (até 06/04/2026)…": a data citada não é a validade deste cupom
    const campo = /^\s*n[aã]o\s/i.test(c.validade || '') ? '' : c.validade || '';
    const fontes = [campo, ...[c.descricao, c.regras, c.condicoes].map(t => (t || '').match(/v[aá]lid[oa]s?\s+at[eé]\s+(?:o\s+dia\s+)?[\d/]+/i)?.[0] || '')];
    for (const t of fontes) {
      // "até 17/11/2021 · até 31/12/2026": vale a data mais tarde
      let fim: Date | null = null;
      for (const m of t.matchAll(/(?:at[eé]\s*(?:o\s+dia\s+)?|^)(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/gi)) {
        const d = +m[1], mes = +m[2];
        if (d < 1 || d > 31 || mes < 1 || mes > 12) continue;
        let ano = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : hoje.getFullYear();
        let dt = new Date(ano, mes - 1, d, 23, 59, 59);
        if (!m[3] && hoje.getTime() - dt.getTime() > 61 * 864e5) dt = new Date(++ano, mes - 1, d, 23, 59, 59);
        if (!fim || dt > fim) fim = dt;
      }
      if (fim) return fim;
    }
    return null;
  });
}
/** Cupom que ainda vale: não foi marcado como expirado na coleta e a data de validade (se houver) não passou. */
export function vigente(c: Cupom, hoje?: Date): boolean {
  if (c.ativo === false) return false;
  // fim da validade em ms, guardado por cupom (a data já fica guardada em validadeCupom): sem criar Date a cada chamada
  let fim = fimValidade.get(c);
  if (fim === undefined) { const v = validadeCupom(c, hoje); fim = v ? v.getTime() : Infinity; fimValidade.set(c, fim); }
  return fim >= (hoje ? hoje.getTime() : Date.now());
}
const fimValidade = new WeakMap<Cupom, number>();
const textoCupom = (c: Cupom) => ((c.descricao || '') + ' . ' + (c.regras || '') + (c.condicoes && c.condicoes !== 'Confira as regras no site da loja' && c.condicoes !== c.regras ? ' . ' + c.condicoes : ''));
const semExclusoes = (t: string) => t.replace(/n[aã]o\s+(?:[eé]\s+)?(?:aplic[aá]vel|v[aá]lid[oa]|vale|se\s+aplica|cumulativ[oa])[^.;!]*/gi, ' ').replace(/exceto[^.;!]*/gi, ' ');

export function especifico(bruto: string): string {
  const t = semExclusoes(bruto);
  for (const m of t.matchAll(/\b(?:no|na|nos|nas|em|do|da|dos|das|de)\s+(?:(?:a|o|um|uma)\s+)?([A-Za-zÀ-ú][\wÀ-ú\-]*)/g)) {
    const w = m[1].toLowerCase();
    if (w.length >= 3 && !GENERICAS.has(w) && !/^[a-zà-ú]{3,}(?:ar|er|ir)$/.test(w)) return m[1];
  }
  const marca = t.match(/\b(?:[Pp]rodutos?|[Ii]tens|[Ll]inha|[Ll]an[cç]amento|[Mm]arca|[Ss]ele[cç][aã]o)\s+([A-ZÀ-Ú][\wÀ-ú]+)/);
  return marca && !GENERICAS.has(marca[1].toLowerCase()) ? marca[1] : '';
}

/** Código que traz a marca/categoria (ex.: PHILCO50, LUUNA200, MOVEIS8) indica cupom de outro produto. */
const CODIGO_OUTRO = /fonte|philco|brit[aâ]nia|britania|midea|elux|electrolux|jbl|luuna|positivo|samsung|^lg|^wap|asics|mantecorp|forever|tcl|elgin|starlink|^star\d|apple|iphone|xiaomi|motorola|^moto|lenovo|^dell|acer|asus|^rog|husky|kingston|brother|epson|razer|anycubic|signature|^grow|^west|^pet\d|moveis|clima|nintendo|xbox|^tv\d|^note|^nb\d|impressora|scanner|^ssd|^mou\d|^mb\d|^ar\w*\d|cafe|^edge|kids|lacta|elma|gulo|baby|instala|madesa|toy|^sono|biscoito|^super\d|brinquedo|eletro|^moto\d|^hello|^quero\d{3}|moda|beleza|pneu|bike|suplement|creatina|^cpu|placa|monitor|tablet|ideatab|avell|^cama|cozinha|limpeza|^buds/i;

export function restricaoCupom(c: Cupom, sec: string): string {
  const t = TEXTO_CUPOM(c).toLowerCase(), propria = PALAVRAS_SECAO[sec] || /$^/;
  const exc = t.match(/n[aã]o\s+(?:[eé]\s+)?(?:aplic[aá]vel|v[aá]lid[oa]|vale|se\s+aplica)\s+(?:a|para|em|aos?|nas?|nos?)\s+([^.;!]{0,220})/);
  if (exc && propria.test(exc[1])) return 'as regras excluem esse tipo de produto';
  const so = t.match(/(?:somente|apenas|s[oó]|exclusiv[oa]s?|v[aá]lid[oa]s?\s+(?:somente|apenas|s[oó]))\s+(?:para|em|n[oa]s?|aos?|na\s+categoria)\s+([^.;!]{0,60})/);
  if (so && PALAVRAS_OUTRAS.test(so[1]) && !propria.test(so[1])) return 'só vale para outra categoria';
  return '';
}

export type TipoEscopo = 'item' | 'geral' | 'selecao' | 'outro' | 'fora';
export interface Escopo { tipo: TipoEscopo; motivo?: string; /** confirmado: o produto está na página do link do cupom */ link?: boolean }

/** Escopo do cupom para um produto (ou só {secao, item}, na coluna de cupons):
 *  item → cita o próprio item · geral → não cita produto/categoria/marca · selecao → "itens selecionados" (confira)
 *  outro → cita outra categoria, produto ou marca · fora → as regras restringem a outra categoria. */
const MARCAS_CUPOM = /\b(alienware|lenovo|ideapad|legion|\bloq\b|asus|vivobook|zenbook|\brog\b|acer|nitro|predator|aspire|samsung|galaxy|dell|inspiron|latitude|\bhp\b|victus|omen|apple|macbook|positivo|vaio|\bmsi\b|avell|multilaser|sony|xbox|nintendo|gigabyte|husky|redragon|iphone|ipad|motorola|moto\s?g\d*|xiaomi|redmi|poco|tcl|\blg\b|philco|hisense|philips|\baoc\b|brit[aâ]nia|toshiba|jbl|hyperx|logitech|razer|corsair|\bxpg\b|adata|kingston|attack\s?shark|pcyes|epson|brother)\b/g;
/** Cupom que cita uma marca/linha ou um código de modelo que o produto não tem (ex.: "citado para Notebook Alienware 15
 *  DA15-C5210H-A30" não vale para um Lenovo). Só quando conhecemos o nome do produto. */
const cacheMarcas = new Map<string, {marcasTexto: string[]; codigos: string[]}>();
function marcasECodigos(bruto: string) {
  let r = cacheMarcas.get(bruto);
  if (!r) {
    const t = semExclusoes(bruto), tl = t.toLowerCase();
    r = {marcasTexto: [...new Set([...tl.matchAll(MARCAS_CUPOM)].map(m => m[1]))],
      codigos: [...t.matchAll(/\b([A-Z0-9]{2,}(?:-[A-Z0-9]{2,}){1,3})\b/g)].map(m => m[1]).filter(cod => /\d/.test(cod) && /[A-Z]/.test(cod) && cod.length >= 8)};
    cacheMarcas.set(bruto, r);
  }
  return r;
}

export function citaOutroModelo(bruto: string, nome?: string, loja?: string): string {
  if (!nome) return '';
  const nl = nome.toLowerCase(), nu = nome.toUpperCase().replace(/\s+/g, '');
  const lj = (loja || '').toLowerCase();   // a marca da própria loja (ex.: "Dell" na Dell.com) não conta
  const {marcasTexto, codigos} = marcasECodigos(bruto);
  const marcas = marcasTexto.filter(m => !lj.includes(m));
  if (marcas.length && !marcas.some(m => nl.includes(m))) return marcas[0];
  for (const cod of codigos) if (!nu.includes(cod)) return cod;
  return '';
}

/** Condições que podem impedir o uso (mostradas junto do preço com cupom). */
export function condicoesCupom(c: Cupom): string[] { return porCupom('condicoesCupom', c, () => condicoesCupomCalc(c)); }
function condicoesCupomCalc(c: Cupom): string[] {
  const t = TEXTO_CUPOM(c).toLowerCase(), out: string[] = [];
  if (/primeira\s+compra|primeiro\s+pedido|novos?\s+clientes?|nunca\s+(?:comprou|compraram)|1[ªa]\s+compra/.test(t)) out.push('só na 1ª compra na loja');
  if (/(?:exclusiv\w*|somente|apenas|s[oó])\s+(?:no|pelo|para\s+o)\s+(?:app|aplicativo)|\bno\s+app\b|pelo\s+app|baixe\s+o\s+app/.test(t)) out.push('só no app da loja');
  if (/\bpix\b/.test(t) && /(?:pagamento|pagando|pagar|via|no)\s+(?:via\s+)?pix|somente\s+pix|exclusivo\s+pix/.test(t)) out.push('só pagando no Pix');
  if (/(?:[uú]nico\s+uso|uma\s+(?:[uú]nica\s+)?(?:vez|utiliza[cç][aã]o)|limitad[oa]\s+a\s+(?:um|1)\s+uso)\s+por\s+(?:cpf|cliente|conta|pessoa)/.test(t)) out.push('1 uso por CPF (se já usou, não vale)');
  if (/\bprime\b|assinantes?|membros?\s+(?:do\s+)?clube|\bmeli\+|clube\s+\w+/.test(t)) out.push('só para assinantes/clube');
  if (/primeira\s+compra\s+no\s+app|primeira\s+compra\s+pelo\s+app/.test(t) && !out.includes('só no app da loja')) out.push('só no app da loja');
  return out;
}

const TIPO_PRODUTO = /\b(?:microfones?|mouses?|teclados?|cadeiras?|monitor(?:es)?|webcams?|mesas?|placas?\s+de\s+v[ií]deo|placas?-m[aã]e|processador(?:es)?|mem[oó]rias?|ssds?|impressoras?|roteador(?:es)?|smart\s?tvs?|notebooks?|caixas?\s+de\s+som|soundbars?)\b/;
/** Código do produto na loja (kabum.com.br/produto/1032835 → "1032835"). */
const codigoNaLoja = (n: {id?: string; url?: string}) => (n.url || '').match(/\/produto\/(\d+)/)?.[1] || (n.id || '').match(/kabum-(\d+)$/)?.[1] || '';
export function escopoCupom(c: Cupom, n: {id?: string; url?: string; secao?: string; item?: string; nome?: string; loja?: string; vendedor?: string; marca?: string}): Escopo {
  // a coleta abriu o link do cupom e anotou os produtos da página: vale só para eles (e com certeza para eles)
  if (n.nome && c.linkTipo === 'produtos' && c.produtosLink?.length) {
    const lista = porCupom('produtosLink', c, () => new Set(c.produtosLink));
    if (lista.has(codigoNaLoja(n))) return {tipo: 'item', motivo: 'este produto está na página do cupom', link: true};
    // campanha grande, lida só em parte: fora da lista ainda pode valer (segue a análise pelo texto)
    if (!c.linkParcial) return {tipo: 'outro', motivo: `o link do cupom é de outro${lista.size > 1 ? 's' : ''} produto${lista.size > 1 ? 's' : ''}`};
  }
  const sec = secaoDe(n), bruto = TEXTO_CUPOM(c);
  const base = porCupom<Map<string, Escopo>>('escopo', c, () => new Map());
  const chave = `${sec}|${n.item || ''}`;
  const r0 = base.get(chave) ?? escopoSemNome(c, n, sec, bruto);
  base.set(chave, r0);
  if (r0.tipo === 'fora') return r0;
  const outro = citaOutroModelo(bruto, n.nome, n.nome ? lojaCupomDe(n as Produto) : '');
  if (outro) return {tipo: 'outro', motivo: `cupom de outra marca ou modelo (${outro})`};
  const marca = n.nome ? porCupom('marcaCodigo', c, () => marcaDoCodigo(c.codigo || '')) : '';
  if (marca && !mesmaMarca(marca, `${n.nome} ${n.marca || ''} ${lojaCupomDe(n as Produto)} ${n.loja || ''}`))
    return {tipo: 'outro', motivo: `cupom de outra marca (${marca})`};
  return r0;
}

/** Marca citada no CÓDIGO do cupom (HYPERX15, JBL30, TCL100, BLACKACER12…): o texto muitas vezes não diz ("15% em produtos participantes"). */
const MARCAS_CODIGO = ['hyperx', 'logitech', 'razer', 'redragon', 'corsair', 'samsung', 'philco', 'jbl', 'asus', 'acer', 'lenovo', 'dell', 'alienware',
  'husky', 'kingston', 'sandisk', 'xiaomi', 'motorola', 'apple', 'iphone', 'intel', 'nvidia', 'gigabyte', 'epson', 'brother', 'electrolux', 'midea',
  'britania', 'mondial', 'elgin', 'positivo', 'multilaser', 'sony', 'nintendo', 'xbox', 'playstation', 'dualsense', 'seagate', 'crucial', 'adata',
  'galax', 'zotac', 'attackshark', 'xpg', 'pcyes', 'alien', 'loq', 'hisense', 'philips', 'fortrek', 'havit', 'machenike', 'steelseries', 'astro', 'oppo', 'realme', 'huawei', 'garmin', 'canon'];
// marcas curtas só no começo do código seguidas de número ou de poucas letras (evita "FULLGIFT" virar LG)
const MARCAS_CURTAS = /^(lg|hp|tcl|aoc|amd|msi|wd)(?=\d|$)/i;
export function marcaDoCodigo(codigo: string): string {
  const c = codigo.toLowerCase();
  const longa = MARCAS_CODIGO.find(m => c.includes(m));
  if (longa) return longa === 'iphone' ? 'apple' : longa;
  const m = c.match(MARCAS_CURTAS);
  return m ? m[1] : '';
}
const APELIDOS_MARCA: Record<string, RegExp> = {
  apple: /apple|iphone|ipad|macbook|airpods/i, dell: /dell|alienware|inspiron|latitude|vostro/i, alienware: /alienware|dell/i,
  playstation: /playstation|\bps\s?[2345]\b|dual\s?sense|sony/i, dualsense: /dual\s?sense|playstation|ps\s?5/i, sony: /sony|playstation|dual\s?sense|bravia/i,
  xbox: /xbox|microsoft/i, nintendo: /nintendo|switch|joy-?con/i, wd: /\bwd\b|western\s+digital/i, hp: /\bhp\b|victus|omen/i, attackshark: /attack\s?shark/i, xpg: /\bxpg\b|adata/i, alien: /alienware|dell/i, loq: /\bloq\b/i, lg: /\blg\b/i,
};
const regMarca = new Map<string, RegExp>();
function mesmaMarca(marca: string, texto: string): boolean {
  let r = APELIDOS_MARCA[marca] || regMarca.get(marca);
  if (!r) regMarca.set(marca, r = new RegExp(marca, 'i'));
  return r.test(texto);
}

/** Escopo pelo que não depende do nome do produto (seção, item, texto e código do cupom). */
function escopoSemNome(c: Cupom, n: {secao?: string; item?: string}, sec: string, bruto: string): Escopo {
  const t = semExclusoes(bruto).toLowerCase();
  const r = restricaoCupom(c, sec);
  if (r) return {tipo: 'fora', motivo: r};
  const it = itemCfg(n);
  if (it && it.cupomItem && it.cupomItem.test(t)) return {tipo: 'item'};
  // cupom que cita outro tipo de produto (microfone, mouse, cadeira…) não vale para console/controle, mesmo dizendo "gamer"
  const tipoOutro = t.match(TIPO_PRODUTO);
  const outroTipo: Escopo | null = sec === 'games' && tipoOutro && !(it?.cupom && it.cupom.test(tipoOutro[0]))
    ? {tipo: 'outro', motivo: `cupom de outro tipo de produto (${tipoOutro[0]})`} : null;
  const cat = (CAT_TXT.find(([, re]) => re.test(t)) || [null])[0];
  const sel = SELECAO.test(t);
  const cod = c.codigo || '';
  if (sec === 'games' && /ps5|play|game|jogo|gamer/i.test(cod) && cat !== 'Games' && !it?.cupomOutro?.test(t)) return {tipo: 'selecao', motivo: 'o código sugere games: confira se este item participa'};
  if (CODIGO_OUTRO.test(cod) && !(it?.cupom && it.cupom.test(cod)) && !(sec === 'computadores' && cat === 'Computadores')) return {tipo: 'outro', motivo: `o código (${cod}) indica outra marca ou produto`};
  if (sec === 'games') {
    if (outroTipo && (cat === 'Games' || cat === 'Informática')) return outroTipo;
    if (cat === 'Games') return /acess[oó]rios?|gamer|perif[eé]ric/.test(t) && !it?.cupomOutro?.test(t)
      ? {tipo: 'selecao', motivo: 'seleção de games/acessórios: confira se este item participa'}
      : {tipo: 'outro', motivo: 'cupom de outro produto de games'};
    if (cat === 'Informática' && /tecnologia|eletr[oô]nicos?|inform[aá]tica/.test(t) && !especifico(bruto.replace(/tecnologia|eletr[oô]nicos?|inform[aá]tica/gi, ''))) return {tipo: 'selecao', motivo: 'seleção de tecnologia: confira se este item participa'};
  } else if (sec === 'pecas') {
    // peças/acessórios de computador: cupom de outro tipo de peça não vale; seleção de informática = teste no carrinho
    if (outroTipo) return outroTipo;
    if (cat === 'Computadores') return {tipo: 'outro', motivo: 'cupom de notebook/PC'};
    if ((cat === 'Informática' || cat === 'Games') && /tecnologia|eletr[oô]nicos?|inform[aá]tica|perif[eé]ric|hardware|componentes|gamer|acess[oó]rios/.test(t))
      return {tipo: 'selecao', motivo: 'seleção de informática: confira se este item participa'};
  } else if (sec === 'computadores') {
    if (cat === 'Computadores') return sel ? {tipo: 'selecao', motivo: 'seleção de computadores: confira se este participa'} : {tipo: 'item'};
    if (cat === 'Informática' && /tecnologia|eletr[oô]nicos?|inform[aá]tica/.test(t)) return {tipo: 'selecao', motivo: 'seleção de tecnologia: confira se este item participa'};
  }
  if (cat) return {tipo: 'outro', motivo: `cupom de ${cat === 'Outros produtos' ? 'outro tipo de produto' : cat.toLowerCase()}`};
  const esp = especifico(bruto);
  if (esp) return {tipo: 'outro', motivo: `cupom de produto/marca específica ("${esp}")`};
  if (sel) return outroTipo || {tipo: 'selecao', motivo: 'só itens selecionados pela loja: confira se este participa'};
  return {tipo: 'geral'};
}

export const PESO_ESCOPO: Partial<Record<TipoEscopo, number>> = {item: 4, geral: 2, selecao: 1};
export const ROTULO_ESCOPO: Record<'item' | 'geral' | 'selecao', [string, string]> = {item: ['orig', 'do item'], geral: ['', 'geral da loja'], selecao: ['velho', 'itens selecionados']};

export function minimoCupom(c: Cupom): number | null { return porCupom('minimoCupom', c, () => minimoCupomCalc(c)); }
function minimoCupomCalc(c: Cupom): number | null {
  if (c.minimo) return c.minimo;
  const m = TEXTO_CUPOM(c).toLowerCase().match(/(?:acima\s+de|a\s+partir\s+de|superiores?\s+a|m[ií]nim[oa]\s+(?:de\s+)?(?:compra\s+)?(?:de\s+)?)\s*r\$\s*([\d.]+(?:,\d{1,2})?)/);
  return m ? numBR(m[1]) : null;
}

export type Desconto = {tipo: 'R$'; v: number} | {tipo: '%'; v: number; teto: number | null};
export function descontoCupom(c: Cupom): Desconto | null { return porCupom('descontoCupom', c, () => descontoCupomCalc(c)); }
function descontoCupomCalc(c: Cupom): Desconto | null {
  const t = TEXTO_CUPOM(c).toLowerCase(), min = minimoCupom(c);
  const teto = t.match(/(?:desconto\s+m[aá]ximo\s+de|limitad[oa]\s+a|limite\s+de|abatimento\s+m[aá]ximo\s+de|m[aá]ximo\s+de)\s*r\$\s*([\d.]+(?:,\d{1,2})?)/);
  const fixo = t.match(/r\$\s*([\d.]+(?:,\d{1,2})?)\s*(?:off|de\s+desconto|de\s+economia|a\s+menos)/) || t.match(/(?:desconto\s+de|ganhe|ganhar|garanta|economize|economia\s+de|receba)\s*r\$\s*([\d.]+(?:,\d{1,2})?)/);
  if (fixo && numBR(fixo[1]) !== min) return {tipo: 'R$', v: numBR(fixo[1])};
  for (const m of t.matchAll(/(\d{1,2})\s*%\s*(?:off|de\s+desconto|a\s+menos)?/g)) {
    if (/at[eé]\s*$/.test(t.slice(Math.max(0, m.index! - 6), m.index))) continue;   // "até 40%": não dá para estimar
    return {tipo: '%', v: +m[1], teto: teto ? numBR(teto[1]) : null};
  }
  return null;
}

/** Texto do desconto do cupom: "10% OFF", "R$ 50 OFF", "10% OFF (até R$ 100)". */
export function rotuloDesconto(d: Desconto | null | undefined): string {
  if (!d) return '';
  const r = (v: number) => reais(v).replace(/,00$/, '');
  return d.tipo === 'R$' ? `${r(d.v)} OFF` : `${d.v}% OFF${d.teto ? ` (até ${r(d.teto)})` : ''}`;
}

/** Faixas de desconto progressivo do texto, da menor compra mínima para a maior. */
function faixasCupom(c: Cupom): {v: number; min: number}[] {
  return porCupom('faixas', c, () => [...TEXTO_CUPOM(c).toLowerCase().matchAll(/r\$\s*([\d.]+(?:,\d{1,2})?)\s*(?:off|de\s+desconto)\s+(?:em\s+)?(?:compras|pedidos)?\s*(?:acima|a\s+partir)\s+de\s+r\$\s*([\d.]+(?:,\d{1,2})?)/g)]
    .map(m => ({v: numBR(m[1]), min: numBR(m[2])})).filter(x => x.v > 0 && x.min > x.v).sort((a, b) => a.min - b.min));
}
export interface Avaliacao { min: number | null; d?: Desconto | null; atinge: boolean | null; estimado: number | null; aviso: string; condicoes?: string[] }
export function avaliarCupom(c: Cupom, n: Produto): Avaliacao {
  const preco = n.precoNum, faixas = faixasCupom(c);
  let min = minimoCupom(c), d = descontoCupom(c);
  // descontos progressivos ("R$ 20 OFF acima de R$ 200; R$ 50 OFF acima de R$ 500…"): vale a maior faixa que o preço atinge
  if (faixas.length >= 2) {
    min = faixas[0].min;
    const f = preco ? faixas.filter(x => x.min <= preco).pop() : undefined;
    if (f) { min = f.min; d = {tipo: 'R$', v: f.v}; }
  }
  const r: Avaliacao = {min, d, atinge: min == null || !preco ? null : preco >= min, estimado: null, aviso: '', condicoes: condicoesCupom(c)};
  if (!preco || !d || r.atinge === false) return r;
  if (d.tipo === 'R$' && min == null && d.v > preco * 0.3) { r.aviso = 'desconto alto e mínimo não informado: deve exigir compra maior'; return r; }
  const abat = d.tipo === 'R$' ? d.v : Math.min(preco * d.v / 100, d.teto ?? Infinity);
  r.estimado = Math.max(0, preco - abat);
  if (d.tipo === '%' && d.teto) r.aviso = `desconto limitado a ${reais(d.teto)}`;
  return r;
}

export interface CupomDoProduto { c: Cupom; e: Escopo; a: Avaliacao; geral: boolean }
/** Chave dos caches por produto: todo campo do produto que muda o resultado (preço, seção/item, loja e vendedor — no
 *  Zoom a loja do cupom é o vendedor —, nome e marca para "cupom de outra marca/modelo", url/id para o link do cupom). */
const chaveDoProduto = (n: Produto) =>
  [n.id, n.precoNum, n.secao, n.item, n.loja, n.vendedor, n.nome, n.marca, n.url].map(v => v ?? '').join('\u0001');
/** Cupons ativos da loja do produto que valem para ele: do item → gerais → de seleção. */
const cacheDaLoja = new WeakMap<Cupom[], Map<string, CupomDoProduto[]>>();
export function cuponsDaLoja(cupons: Cupom[], n: Produto): CupomDoProduto[] {
  let m = cacheDaLoja.get(cupons);
  if (!m) cacheDaLoja.set(cupons, m = new Map());
  const k = chaveDoProduto(n);
  let r = m.get(k);
  if (!r) { r = cuponsDaLojaCalc(cupons, n); m.set(k, r); }
  return r;
}
/** 👎 "Não funcionou": cupons que a pessoa testou no carrinho e a loja recusou. Vale para o mesmo código, na mesma loja,
 *  para o mesmo tipo de produto (HYPERX15 recusado num controle de PS5 da KaBuM! some dos outros controles de PS5 da KaBuM!). */
let NAO_FUNCIONOU: ReadonlySet<string> = new Set();
const tipoDoProduto = (n: Produto) => n.item || secaoDe(n);
export const chaveNaoFuncionou = (codigo: string, n: Produto) => `${lojaCupomDe(n)}|${codigo.toUpperCase()}|${tipoDoProduto(n)}`;
/** Troca a lista (o app passa a lista guardada no aparelho; depois cria um novo array de cupons para refazer os preços). */
export function definirNaoFuncionou(s: ReadonlySet<string>) { NAO_FUNCIONOU = s; }
/** Códigos marcados como "não funcionou" para este produto (para mostrar "desfazer"). */
export function naoFuncionaramPara(n: Produto): string[] {
  const ini = `${lojaCupomDe(n)}|`, fim = `|${tipoDoProduto(n)}`;
  return [...NAO_FUNCIONOU].filter(k => k.startsWith(ini) && k.endsWith(fim)).map(k => k.slice(ini.length, k.length - fim.length));
}
/** Cupons da lista separados por loja (na ordem da lista), uma vez por array de cupons: cada produto só olha os da sua loja. */
const cachePorLoja = new WeakMap<Cupom[], Map<string, Cupom[]>>();
function cuponsDaLojaBrutos(cupons: Cupom[], loja: string): Cupom[] {
  let m = cachePorLoja.get(cupons);
  if (!m) {
    cachePorLoja.set(cupons, m = new Map());
    for (const c of cupons) {
      const l = lojaDoCupom(c);
      const a = m.get(l);
      if (a) a.push(c); else m.set(l, [c]);
    }
  }
  return m.get(loja) || [];
}
function cuponsDaLojaCalc(cupons: Cupom[], n: Produto): CupomDoProduto[] {
  const loja = lojaCupomDe(n);
  const ordemAval = (a: Avaliacao) => a.atinge === false ? 2 : a.estimado != null ? 0 : 1;
  return cuponsDaLojaBrutos(cupons, loja).filter(c => vigente(c) && !(NAO_FUNCIONOU.size && NAO_FUNCIONOU.has(chaveNaoFuncionou(c.codigo || c.id, n))))
    .map(c => ({c, e: escopoCupom(c, n)})).filter(x => PESO_ESCOPO[x.e.tipo])
    .map(x => {
      const min = minimoCupom(x.c);
      const a: Avaliacao = x.e.tipo === 'selecao' ? {min, atinge: min == null || !n.precoNum ? null : n.precoNum >= min, estimado: null, aviso: ''} : avaliarCupom(x.c, n);
      return {...x, a, geral: x.e.tipo !== 'item'};
    })
    .sort((x, y) => (PESO_ESCOPO[y.e.tipo]! - PESO_ESCOPO[x.e.tipo]!) || (ordemAval(x.a) - ordemAval(y.a)) || ((x.a.estimado ?? 1e12) - (y.a.estimado ?? 1e12)));
}
export function cuponsForaDaLoja(cupons: Cupom[], n: Produto): number {
  const loja = lojaCupomDe(n);
  return cuponsDaLojaBrutos(cupons, loja).filter(c => vigente(c) && !PESO_ESCOPO[escopoCupom(c, n).tipo]).length;
}
/** Melhor preço estimado com algum cupom da loja (para o card). */
export function melhorComCupom(cupons: Cupom[], n: Produto): CupomDoProduto | null {
  return precoComCupom(cupons, n).melhor;
}

export interface PrecoComCupom {
  /** menor preço com um cupom que vale para o item e atinge a compra mínima */
  melhor: CupomDoProduto | null;
  /** se o melhor tem condição (1ª compra, app, Pix, clube): o melhor SEM condição, quando existe e é diferente */
  semCondicao: CupomDoProduto | null;
  /** cupom de "itens selecionados" que, se o item participar, daria preço menor (estimado); primeiro o que o código cita o item */
  talvez: Talvez | null;
  /** outros cupons de seleção que também podem valer (até 2) */
  talvezOutros: Talvez[];
}
/** O cupom de seleção cita este produto: o código cita o tipo (CONTROLE10, DUALSENSE15) ou o texto cita o item
 *  ("controles DualSense selecionados", "notebooks selecionados" para notebook). */
function citaOProduto(c: Cupom, n: Produto): boolean {
  const it = itemCfg(n);
  if (it) return !!(it.cupom?.test(c.codigo || '') || (it.cupomItem || it.cupom)?.test(semExclusoes(TEXTO_CUPOM(c))));
  // "mochilas para notebook", "suporte para PC": é acessório, não cita o computador
  const t = semExclusoes(TEXTO_CUPOM(c)).replace(/(?:para|p\/|de)\s+(?:notebooks?|computador\w*|pcs?|desktops?)\b/gi, ' ');
  return secaoDe(n) === 'computadores' && /notebooks?|computador(?:es)?|pcs?|desktops?|all[\s-]?in[\s-]?one|\bnb\d|^note/i.test(t + ' ' + (c.codigo || ''));
}
export type Talvez = CupomDoProduto & {estimado: number; provavel: boolean; /** desconto alto com motivo para desconfiar (ver irregularidadeAlto) */ alerta?: boolean};
/** Acima disso (fração do preço) o cupom precisa de prova de que vale para o item. */
export const ALTO_DESCONTO = 0.15;
// cupom só para alguns minutos/horário ("vale só por 30 minutos, das 12h às 12h30") ou relâmpago
const POUCO_TEMPO = /(?:vale|v[aá]lid[oa])\s+(?:s[oó]\s+|apenas\s+)?(?:por|durante)\s+\d+\s*min|das\s+\d{1,2}\s*h(?:\d{2})?\s*(?:[àa]s?|at[eé])\s+\d{1,2}\s*h|rel[aâ]mpago/i;
/** Desconto alto (> 15%) continua valendo, a não ser que o texto mostre um motivo para ser improvável neste produto. */
export function irregularidadeAlto(x: CupomDoProduto): string {
  if (x.e.link) return '';   // conferido na página do cupom
  const t = semExclusoes(TEXTO_CUPOM(x.c)).toLowerCase();
  // "monitores selecionados", "produtos específicos": mesmo citando o tipo do item, só vale para parte deles
  if (SELECAO.test(t)) return 'o cupom é só para itens selecionados ou específicos';
  if (x.a.d?.tipo === 'R$' && x.a.min == null) return 'o cupom não informa a compra mínima';
  if (POUCO_TEMPO.test(t)) return 'o cupom vale só por pouco tempo ou num horário';
  return '';
}
/** Preço final que o usuário paga: aplica cada cupom da loja que vale para o item (categoria, modelo e compra mínima). */
const cachePreco = new WeakMap<Cupom[], Map<string, PrecoComCupom>>();
export function precoComCupom(cupons: Cupom[], n: Produto): PrecoComCupom {
  let m = cachePreco.get(cupons);
  if (!m) cachePreco.set(cupons, m = new Map());
  const k = chaveDoProduto(n);
  let r = m.get(k);
  if (!r) { r = precoComCupomCalc(cupons, n); m.set(k, r); }
  return r;
}
function precoComCupomCalc(cupons: Cupom[], n: Produto): PrecoComCupom {
  const preco = n.precoNum as number;
  const l = cuponsDaLoja(cupons, n);
  const ok = l.filter(x => x.e.tipo !== 'selecao' && x.a.estimado != null && x.a.estimado < preco)
    .sort((a, b) => a.a.estimado! - b.a.estimado! || (a.a.condicoes?.length || 0) - (b.a.condicoes?.length || 0));
  // desconto alto (> 15% do preço) continua valendo, salvo se o texto mostrar irregularidade (itens selecionados,
  // R$ sem compra mínima, só por minutos/horário): aí vai para "teste no carrinho" com o motivo.
  const altos: Talvez[] = [];
  const conf = ok.filter(x => {
    const pct = (preco - x.a.estimado!) / preco, irr = pct > ALTO_DESCONTO ? irregularidadeAlto(x) : '';
    if (!irr) return true;
    altos.push({...x, e: {tipo: 'selecao', motivo: `desconto alto (${Math.round(pct * 100)}%) e ${irr}: confira no carrinho`},
      estimado: x.a.estimado!, provavel: false, alerta: true});
    return false;
  });
  const melhor = conf[0] || null;
  const semCondicao = melhor && melhor.a.condicoes?.length ? conf.find(x => !x.a.condicoes?.length) || null : null;
  const ref = melhor ? melhor.a.estimado! : preco;
  const lista = [...l.filter(x => x.e.tipo === 'selecao' && x.a.atinge !== false)
    .map(x => ({...x, estimado: avaliarCupom(x.c, n).estimado, provavel: citaOProduto(x.c, n)}))
    // cupom de "itens selecionados" sem nada que ligue ao produto (KaBuM!: quase todo cupom é de UM produto ou campanha do link)
    // não aparece no card: na prática nunca vale. Continua na coluna de cupons da loja.
    .filter(x => x.provavel), ...altos]
    .filter((x): x is Talvez => x.estimado != null && x.estimado < ref - 0.5)
    .sort((a, b) => (+b.provavel - +a.provavel) || a.estimado - b.estimado);
  // no quadro "Com cupom (se valer)" só entra cupom de seleção plausível: o código cita o tipo do produto, ou o desconto
  // é de até 25%. Os de 40–45% "para produtos específicos" (ex.: JOGUIN, ENDGAME40) quase nunca valem: ficam em "outros para testar".
  const plausivel = (x: Talvez) => x.provavel || (preco > 0 && (preco - x.estimado) / preco <= 0.25);
  const talvez = lista.find(plausivel) || null;
  return {melhor, semCondicao, talvez, talvezOutros: lista.filter(x => x !== talvez).slice(0, 2)};
}

/** Preço para ordenar "Menor preço com cupom": o mesmo valor do quadro "Com cupom" do card (verde = vale; azul = "se valer"),
 *  ou o preço da loja quando não há cupom. Assim a lista fica na ordem do que aparece na tela. */
export const precoFinal = (pc: PrecoComCupom | undefined, n: Produto) => pc?.melhor?.a.estimado ?? pc?.talvez?.estimado ?? n.precoNum ?? 1e12;

/** Coluna de cupons: os relevantes para o card selecionado, ordenados (item → categoria do card → loja toda). */
export function contextoCupons(secao: SecaoCfg, nome: string, produtosSelecionados: Produto[], cupomItem: RegExp | null | undefined): ContextoCupons {
  const lojas = new Set([...(secao.lojasCupom || []), ...produtosSelecionados.map(lojaCupomDe).filter(Boolean)]);
  return {nome, secao, lojas, pesos: secao.pesosCupom, cupom: cupomItem};
}

export interface FiltrosCupom { loja: string; cat: string; velhos: boolean; todos: boolean }
export function listaCupons(cupons: Cupom[], ctx: ContextoCupons, alvo: {secao: string; item: string}, f: FiltrosCupom) {
  const esc = new Map(cupons.map(c => [c, escopoCupom(c, alvo)]));
  const relevante = (c: Cupom) => f.todos || (ctx.lojas.has(lojaDoCupom(c)) && !!PESO_ESCOPO[esc.get(c)!.tipo]);
  const lojas = [...new Set(cupons.filter(relevante).map(lojaDoCupom))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const loja = lojas.includes(f.loja) ? f.loja : '';
  const ativos = cupons.filter(c => vigente(c) && relevante(c)).length;
  const peso = (c: Cupom) => (PESO_ESCOPO[esc.get(c)!.tipo] || 0) * 10 + pesoCupom(c, ctx);
  const visiveis = cupons
    .filter(c => relevante(c) && (!loja || lojaDoCupom(c) === loja) && (f.velhos || vigente(c)) && (!f.cat || catCupom(c) === f.cat))
    .sort((a, b) => peso(b) - peso(a));
  return {lojas, loja, ativos, visiveis, escopo: (c: Cupom) => esc.get(c)!};
}

/** Lojas do contexto sem cupom com código público agora (texto do topo da coluna). */
export function lojasSemCupom(cupons: Cupom[], ctx: ContextoCupons, produtosSelecionados: Produto[]) {
  const comCupom = new Set(cupons.filter(c => vigente(c)).map(lojaDoCupom));
  const lojasProd = [...new Set(produtosSelecionados.map(lojaCupomDe).filter(Boolean))];
  const semCupom = [...ctx.lojas].filter(l => !comCupom.has(l) && (lojasProd.includes(l) || ['Shopee', 'Temu', 'AliExpress'].includes(l)));
  return {lojasProd, semCupom};
}

export { SECOES };
