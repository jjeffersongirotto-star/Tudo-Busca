import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { DADOS, ESPERADO } from './fixture';
import { catCupom, minimoCupom, descontoCupom, escopoCupom, cuponsDaLoja, melhorComCupom, cuponsForaDaLoja, avaliarCupom, contextoCupons, listaCupons, precoComCupom, rotuloDesconto, vigente } from '../src/logica/cupons';
import type { Cupom, Produto } from '../src/logica/tipos';
import { separarSecoes, secaoAtual, itemAtual, nomeSel, produtosSel, type Selecao } from '../src/logica/secoes';

const {pcs, jogos} = separarSecoes(DADOS.produtos);

describe('cupons = página original', () => {
  // a validade dos cupons é comparada com a data de hoje: os testes usam a data da coleta do fixture
  beforeAll(() => { vi.useFakeTimers({toFake: ['Date']}); vi.setSystemTime(new Date('2026-11-11T12:00:00-03:00')); });
  afterAll(() => { vi.useRealTimers(); });
  it('categoria, mínimo, desconto e escopo de cada cupom', () => {
    for (const c of DADOS.cupons) {
      expect([c.id, catCupom(c)]).toEqual([c.id, ESPERADO.catCupom[c.id]]);
      expect([c.id, minimoCupom(c)]).toEqual([c.id, ESPERADO.minimo[c.id]]);
      const d = descontoCupom(c), de = ESPERADO.desconto[c.id];
      expect([c.id, d]).toEqual([c.id, de]);
      const esc = [escopoCupom(c, {secao: 'computadores', item: ''}), escopoCupom(c, {secao: 'games', item: 'controle-ps5'}), escopoCupom(c, {secao: 'games', item: ''})];
      expect([c.id, esc]).toEqual([c.id, ESPERADO.escopos[c.id]]);
    }
  });
  it('cupons de cada produto: ordem, ✔/✖ mínimo, preço estimado, melhor e fora da loja', () => {
    const porId = new Map(DADOS.produtos.map(n => [n.id, n]));
    for (const [id, esperado] of Object.entries(ESPERADO.cuponsProduto)) {
      const n = porId.get(id)!;
      expect([id, cuponsDaLoja(DADOS.cupons, n).map(x => [x.c.id, x.e.tipo, x.a.atinge, x.a.estimado, x.a.aviso])]).toEqual([id, esperado]);
      const m = melhorComCupom(DADOS.cupons, n);
      expect([id, m ? [m.c.id, m.a.estimado] : null]).toEqual([id, ESPERADO.melhor[id]]);
      expect([id, cuponsForaDaLoja(DADOS.cupons, n)]).toEqual([id, ESPERADO.foraLoja[id]]);
    }
  });
  it('coluna de cupons segue o card selecionado', () => {
    const sels: Record<string, Selecao> = {pc: {secao: 'computadores', sub: 'todos', item: ''}, ps5: {secao: 'games', sub: 'acessorios', item: 'controle-ps5'}};
    for (const [k, sel] of Object.entries(sels)) {
      const ctx = contextoCupons(secaoAtual(sel), nomeSel(sel), produtosSel(sel, pcs, jogos), itemAtual(sel)?.cupom);
      const r = listaCupons(DADOS.cupons, ctx, {secao: sel.secao, item: sel.item}, {loja: '', cat: '', velhos: false, todos: false});
      expect(r.visiveis.map(c => c.id)).toEqual(ESPERADO.coluna[k]);
    }
  });
});

describe('avaliação de cupom (casos)', () => {
  const n = {id: 'p', nome: 'Controle', precoNum: 400};
  it('% com teto', () => {
    const a = avaliarCupom({id: 'c', descricao: '10% OFF, desconto máximo de R$ 30'}, n);
    expect(a.estimado).toBe(370); expect(a.aviso).toBe('desconto limitado a R$ 30,00');
  });
  it('não atinge o mínimo', () => {
    const a = avaliarCupom({id: 'c', descricao: 'R$ 50 OFF em compras acima de R$ 500'}, n);
    expect(a.atinge).toBe(false); expect(a.estimado).toBeNull();
  });
  it('"até 40%" não é estimado', () => expect(descontoCupom({id: 'c', descricao: 'Até 40% OFF em games'})).toBeNull());
  it('R$ alto sem mínimo gera aviso', () => {
    const a = avaliarCupom({id: 'c', descricao: 'R$ 200 OFF'}, n);
    expect(a.estimado).toBeNull(); expect(a.aviso).toMatch(/mínimo não informado/);
  });
});

describe('preço com cupom', () => {
  const base = {id: 'x', loja: 'KaBuM!', secao: 'games', precoNum: 371, nome: 'Controle Sony DualSense PS5 Sem Fio'} as Produto;
  const cup = (codigo: string, descricao: string, regras = '', minimo?: number) => ({id: codigo, codigo, loja: 'KaBuM!', descricao, regras, minimo, ativo: true}) as unknown as Cupom;
  it('compra mínima acima do preço não vale; abaixo vale e desconta', () => {
    const c = [cup('TONO', 'Cupom KaBuM! 5% OFF na primeira compra', 'Válido na primeira compra acima de R$499', 499)];
    expect(precoComCupom(c, base).melhor).toBeNull();
    const r = precoComCupom(c, {...base, precoNum: 557} as Produto).melhor!;
    expect(r.a.estimado).toBeCloseTo(529.15, 1);
    expect(r.a.condicoes).toContain('só na 1ª compra na loja');
  });
  it('cupom de TV/eletro/móveis ou de outro modelo não vale', () => {
    const c = [cup('TV100', 'R$100 OFF em Smart TV'), cup('150ELETRO', 'Economia de R$50', 'Promoção aplicada a produtos específicos'),
      cup('ESQ10', 'Cupom citado para Notebook Alienware 15 DA15-C5210H-A30')];
    expect(precoComCupom(c, base).melhor).toBeNull();
    const nb = {...base, secao: 'computadores', nome: 'Notebook Lenovo IdeaPad Slim 3', precoNum: 3749} as Produto;
    expect(cuponsDaLoja(c, nb).some(x => x.c.codigo === 'ESQ10')).toBe(false);
  });
  it('cupom geral da loja vale e escolhe o menor preço', () => {
    const c = [cup('GERAL5', '5% OFF em todo o site'), cup('GERAL30', 'R$30 OFF em todo o site')];
    const r = precoComCupom(c, base);
    expect(r.melhor!.c.codigo).toBe('GERAL30');
    expect(r.melhor!.a.estimado).toBe(341);
  });
  it('cupom de itens selecionados mostra o preço possível, primeiro o que o código cita o item', () => {
    const c = [cup('ENDGAME40', '40% de desconto em eletrônicos, válido para itens selecionados.'),
      cup('CONTROLE10', 'Cupom KaBuM! com 10% OFF', 'Desconto em produtos selecionados: insira o código no carrinho para validar.')];
    const r = precoComCupom(c, {...base, item: 'controle-ps5'} as Produto);
    expect(r.melhor).toBeNull();
    expect(r.talvez!.c.codigo).toBe('CONTROLE10');
    expect(r.talvez!.provavel).toBe(true);
    expect(r.talvez!.estimado).toBeCloseTo(333.9, 1);
    expect(r.talvezOutros.map(x => x.c.codigo)).toEqual([]);   // ENDGAME40: nada liga ao controle → não aparece no card
  });
});

describe('rótulo do desconto', () => {
  it('mostra % ou valor fixo', () => {
    expect(rotuloDesconto({tipo: '%', v: 10, teto: null})).toBe('10% OFF');
    expect(rotuloDesconto({tipo: 'R$', v: 50})).toMatch(/^R\$\s50 OFF$/);
    expect(rotuloDesconto({tipo: '%', v: 15, teto: 100})).toMatch(/^15% OFF \(até R\$\s100\)$/);
  });
});

describe('cupom de outro tipo de produto', () => {
  const ps5 = {id: 'p', loja: 'KaBuM!', secao: 'games', sub: 'consoles', item: 'console-ps5', precoNum: 4184, nome: 'Console PlayStation 5 Slim Digital'} as Produto;
  const cup = (codigo: string, descricao: string, regras = '') => ({id: codigo, codigo, loja: 'KaBuM!', descricao, regras, ativo: true}) as unknown as Cupom;
  it('microfone gamer não vale para console', () => {
    expect(escopoCupom(cup('MIC12OFF', 'Código KaBuM! garante 12% OFF em microfone gamer', '12% OFF em Microfone selecionado'), ps5).tipo).toBe('outro');
  });
  it('cupom de itens selecionados genérico continua como "teste no carrinho"', () => {
    expect(escopoCupom(cup('ENDGAME40', 'Pague 40% a menos', '40% de desconto em eletrônicos, válido para itens selecionados.'), ps5).tipo).toBe('selecao');
  });
});

describe('cupons de peças de computador', () => {
  const ssd = {id: 's', loja: 'KaBuM!', secao: 'pecas', sub: 'acessorios', item: 'pc-armazenamento', precoNum: 399, nome: 'SSD Kingston NV2 1TB NVMe'} as Produto;
  const cup = (codigo: string, descricao: string, regras = '') => ({id: codigo, codigo, loja: 'KaBuM!', descricao, regras, ativo: true}) as unknown as Cupom;
  it('cupom de SSD vale; de notebook e de mouse não', () => {
    expect(escopoCupom(cup('SSD10', '10% OFF em SSD Kingston'), ssd).tipo).toBe('item');
    expect(escopoCupom(cup('NOTE15OFF', 'Cupom KaBuM!: 15% OFF em notebooks participantes'), ssd).tipo).toBe('outro');
    expect(escopoCupom(cup('REDCOBRA', 'Mouse Redragon Cobra com 25% de desconto'), ssd).tipo).toBe('outro');
  });
  it('seleção de informática = teste no carrinho', () => {
    expect(escopoCupom(cup('CASANINJA10', 'Desconto KaBuM!: 10% OFF nos produtos participantes', 'Garanta economia com 10% OFF em produtos de tecnologia participantes.'), ssd).tipo).toBe('selecao');
  });
});

describe('cupom de seleção com desconto grande', () => {
  const ds = {id: 'x', loja: 'KaBuM!', secao: 'games', sub: 'acessorios', item: 'controle-ps5', precoNum: 371.07, nome: 'Controle Sem Fio Sony DualSense PS5'} as Produto;
  const cup = (codigo: string, descricao: string, regras = '') => ({id: codigo, codigo, loja: 'KaBuM!', descricao, regras, ativo: true}) as unknown as Cupom;
  it('JOGUIN (45% "produtos específicos") e NOVAFONTE não aparecem no card de controle', () => {
    const r = precoComCupom([cup('JOGUIN', 'Cupom KaBuM! libera 45% de desconto agora', 'Promoção aplicada a produtos específicos.'),
      cup('NOVAFONTE', 'Garanta descontos no site com 15% aplicando cupom KaBuM!', 'Oferta válida para itens selecionados')], ds);
    expect(r.talvez).toBeNull();
    expect(r.talvezOutros).toEqual([]);
  });
});

describe('marca no código do cupom', () => {
  const cup = (codigo: string, descricao = 'Compre com cupom exclusivo e ganhe 15% OFF', regras = 'Clique no link para conhecer os produtos participantes.') =>
    ({id: codigo, codigo, loja: 'KaBuM!', descricao, regras, ativo: true}) as unknown as Cupom;
  const controle = {id: 'c', loja: 'KaBuM!', secao: 'games', sub: 'acessorios', item: 'controle-ps5', precoNum: 387, nome: 'Controle Sony DualSense PS5'} as Produto;
  const headset = {id: 'h', loja: 'KaBuM!', secao: 'pecas', sub: 'acessorios', item: 'pc-headset', precoNum: 299, nome: 'Headset Gamer HyperX Cloud Stinger 2'} as Produto;
  it('HYPERX15 não vale para controle de PS5, mas vale para headset HyperX', () => {
    expect(escopoCupom(cup('HYPERX15'), controle).tipo).toBe('outro');
    expect(escopoCupom(cup('HYPERX15'), headset).tipo).not.toBe('outro');
  });
  it('marca curta só no começo (FULLGIFT não é LG); LENOVO na loja Lenovo vale', () => {
    expect(escopoCupom(cup('FULLGIFT'), controle).tipo).not.toBe('outro');
    expect(escopoCupom(cup('LG100'), controle).tipo).toBe('outro');
    const nb = {id: 'n', loja: 'Lenovo', secao: 'computadores', precoNum: 3000, nome: 'Notebook IdeaPad Slim 3'} as Produto;
    expect(escopoCupom({...cup('LENOVO55', 'R$ 55 OFF em notebooks Lenovo'), loja: 'Lenovo'} as Cupom, nb).tipo).not.toBe('outro');
  });
});

describe('desconto alto e validade', () => {
  const prod = {id: 'p1', nome: 'Controle DualSense PS5 Branco', loja: 'Amazon', secao: 'games', item: 'controle-ps5', precoNum: 320} as Produto;
  const cup = (x: Partial<Cupom>): Cupom => ({id: x.codigo || 'x', loja: 'Amazon', ativo: true, ...x});
  it('desconto alto sem irregularidade continua; com irregularidade vai para "teste no carrinho"', () => {
    expect(precoComCupom([cup({codigo: 'VINTE', descricao: '20% OFF em compras'})], prod).melhor?.c.codigo).toBe('VINTE');
    expect(precoComCupom([cup({codigo: 'T80M', descricao: 'R$ 80 OFF em compras acima de R$ 300'})], prod).melhor?.c.codigo).toBe('T80M');
    for (const [codigo, descricao, motivo] of [['GANHE80', 'R$ 80 OFF em compras na Amazon', 'compra mínima'], ['PRIME20', '20% OFF. Vale só por 30 minutos, das 12h às 12h30.', 'pouco tempo']]) {
      const pc = precoComCupom([cup({codigo, descricao})], prod);
      expect(pc.melhor).toBeNull();
      const t = [pc.talvez, ...pc.talvezOutros].find(x => x?.c.codigo === codigo);
      expect(t?.alerta ? t.e.motivo : '').toContain(motivo);
    }
    expect(precoComCupom([cup({codigo: 'DEZ', descricao: '10% OFF em produtos selecionados'})], prod).melhor).toBeNull();   // seleção comum: já era teste
  });
  it('"selecionados", código de marca e descontos progressivos', () => {
    const mon = {id: 'm1', nome: 'Monitor Gamer LG 24" Full HD', loja: 'KaBuM!', secao: 'pecas', item: 'pc-monitor', precoNum: 469} as Produto;
    const ks = (x: Partial<Cupom>) => cup({loja: 'KaBuM!', ...x});
    expect(precoComCupom([ks({codigo: 'MONITOR25', descricao: '25% OFF. Monitores selecionados com desconto exclusivo'})], mon).melhor).toBeNull();
    expect(escopoCupom(ks({codigo: 'ATTACKSHARK25', descricao: '25% OFF em monitores'}), mon).tipo).toBe('outro');
    const black = cup({loja: 'Americanas', codigo: 'BLACK', descricao: 'R$250 de economia',
      regras: 'Descontos progressivos: R$20 OFF em compras acima de R$200; R$50 OFF em compras acima de R$500; R$100 OFF em compras acima de R$1.000; R$250 OFF em compras acima de R$3.000.'});
    const ctl = {...prod, loja: 'Americanas', precoNum: 599.99} as Produto;
    expect(avaliarCupom(black, ctl).estimado).toBeCloseTo(549.99);
    expect(avaliarCupom(black, {...ctl, precoNum: 150} as Produto).atinge).toBe(false);
  });
  it('validade: com e sem ano, várias datas, e "não confirmada"', () => {
    const hoje = new Date(2026, 10, 29, 10);
    expect(vigente(cup({validade: 'Até 28/11'}), hoje)).toBe(false);
    expect(vigente(cup({validade: 'Até 30/11'}), hoje)).toBe(true);
    expect(vigente(cup({validade: 'Até 05/01'}), hoje)).toBe(true);   // de janeiro do ano que vem
    expect(vigente(cup({validade: 'até 17/11/2021 · até 31/12/2026'}), hoje)).toBe(true);
    expect(vigente(cup({validade: 'até 26/11/2026'}), hoje)).toBe(false);
    expect(vigente(cup({validade: 'não confirmada (até 06/04/2026)'}), hoje)).toBe(true);
    expect(vigente(cup({validade: 'não informada', regras: 'Válido até 20/11/2026 ou enquanto durar'}), hoje)).toBe(false);
    expect(vigente(cup({validade: 'até 04/12/2026', ativo: false}), hoje)).toBe(false);
  });
});

describe('👎 não funcionou', () => {
  it('some do produto e dos do mesmo tipo na mesma loja; desfazer traz de volta', async () => {
    const {definirNaoFuncionou, chaveNaoFuncionou, naoFuncionaramPara} = await import('../src/logica/cupons');
    const a = {id: 'a', nome: 'Controle DualSense PS5', loja: 'KaBuM!', secao: 'games', item: 'controle-ps5', precoNum: 400} as Produto;
    const b = {...a, id: 'b', nome: 'Controle DualSense Edge'} as Produto, tv = {...a, id: 't', item: 'tv', nome: 'Smart TV 50'} as Produto;
    const cs: Cupom[] = [{id: 'k', codigo: 'DEZ10', loja: 'KaBuM!', descricao: '10% OFF em compras', ativo: true}];
    expect(precoComCupom(cs, a).melhor?.c.codigo).toBe('DEZ10');
    definirNaoFuncionou(new Set([chaveNaoFuncionou('dez10', a)]));
    const cs2 = [...cs];
    expect(precoComCupom(cs2, a).melhor).toBeNull();
    expect(precoComCupom(cs2, b).melhor).toBeNull();
    expect(precoComCupom(cs2, tv).melhor?.c.codigo).toBe('DEZ10');
    expect(naoFuncionaramPara(b)).toEqual(['DEZ10']);
    definirNaoFuncionou(new Set());
    expect(precoComCupom([...cs], a).melhor?.c.codigo).toBe('DEZ10');
  });
});

describe('controle de PS5 na KaBuM! (cupons reais de 29/11)', () => {
  it('nenhum cupom de outro produto/campanha aparece no card', () => {
    const n = {id: 'z', loja: 'KaBuM!', secao: 'games', sub: 'acessorios', item: 'controle-ps5', precoNum: 371.07, nome: 'Controle Sem Fio Sony DualSense, PlayStation 5, Bluetooth, Midnight Black - CFI-ZCT2W'} as Produto;
    const k = (codigo: string, descricao: string, regras: string) => ({id: codigo, codigo, loja: 'KaBuM!', descricao, regras, ativo: true}) as Cupom;
    const pc = precoComCupom([
      k('BLACKXPG15OFF', 'Pague 15% a menos com cupom KaBuM!', 'Garanta economia com 15% OFF em produtos de tecnologia participantes.'),
      k('JOGUIN', 'Cupom KaBuM! libera 45% de desconto agora', 'Promoção aplicada a produtos específicos. Acesse o link e confira!'),
      k('ENDGAME40', 'Pague 40% a menos com cupom KaBuM!', 'Tecnologia com desconto especial, aproveite antes que acabe.'),
      k('DRAMOFF11', 'Cupom KaBuM! libera 11% de desconto agora', 'Ganhe 11% de desconto no produto participante indicado no link.'),
      k('TV200', 'Smart TV TCL 65', 'R$200 OFF em TVs selecionadas. Cupons limitados.'),
    ], n);
    expect([pc.melhor, pc.talvez, pc.talvezOutros.length]).toEqual([null, null, 0]);
  });
});

describe('produtos da página do cupom (link conferido na coleta)', () => {
  const ctl = {id: 'g-controle-ps5-kabum-1032835', url: 'https://www.kabum.com.br/produto/1032835', loja: 'KaBuM!', secao: 'games', sub: 'acessorios', item: 'controle-ps5', precoNum: 371.07, nome: 'Controle Sem Fio Sony DualSense Midnight Black'} as Produto;
  const outro = {...ctl, id: 'g-controle-ps5-kabum-1', url: 'https://www.kabum.com.br/produto/1'} as Produto;
  const c = {id: 'k', codigo: 'JOGUIN', loja: 'KaBuM!', descricao: 'Cupom KaBuM! libera 45% de desconto agora', regras: 'Promoção aplicada a produtos específicos.',
    ativo: true, linkTipo: 'produtos', produtosLink: ['1032835', '77']} as Cupom;
  it('produto da lista: confirmado, mesmo com desconto alto e "produtos específicos"', () => {
    const pc = precoComCupom([c], ctl);
    expect(pc.melhor?.c.codigo).toBe('JOGUIN');
    expect(pc.melhor?.e.link).toBe(true);
  });
  it('produto fora da lista: não aparece', () => {
    const pc = precoComCupom([c], outro);
    expect([pc.melhor, pc.talvez, pc.talvezOutros.length]).toEqual([null, null, 0]);
  });
});

describe('cache por produto', () => {
  it('mesmo id e preço, vendedor diferente no Zoom: cupons da loja certa (o cache não mistura)', () => {
    const cupons: Cupom[] = [
      {id: 'k', loja: 'KaBuM!', codigo: 'K10', descricao: 'R$ 10 OFF em notebooks acima de R$ 100'},
      {id: 'a', loja: 'Amazon', codigo: 'A20', descricao: 'R$ 20 OFF em notebooks acima de R$ 100'},
    ];
    const base: Produto = {id: 'zoom-1', nome: 'Notebook X', loja: 'Zoom/Buscapé', precoNum: 3000, secao: 'computadores', item: ''};
    const k = cuponsDaLoja(cupons, {...base, vendedor: 'KaBuM!'}).map(x => x.c.id);
    const a = cuponsDaLoja(cupons, {...base, vendedor: 'Amazon'}).map(x => x.c.id);
    expect(k).toEqual(['k']);
    expect(a).toEqual(['a']);
    expect(precoComCupom(cupons, {...base, vendedor: 'Amazon'}).melhor?.c.id).toBe('a');
    expect(precoComCupom(cupons, {...base, vendedor: 'KaBuM!'}).melhor?.c.id).toBe('k');
  });
});
