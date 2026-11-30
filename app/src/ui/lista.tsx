/** Coluna do meio: título, filtros, regras e os cards (favoritos primeiro, de 50 em 50). */
import { memo, useMemo, useState } from 'react';
import { Pressable, View, StyleSheet, useWindowDimensions } from 'react-native';
import { T, Meta, Tag, Botao, Select, Check, Foto, Barra, Recolhivel, Icone } from './base';
import { C, F, RAIO } from './tema';
import { useApp } from './estado';
import { InfoPC, InfoG, TagCat, TagPerfil, BadgeDesc } from './detalhes';
import { RegrasPC, SobreG, RegrasTV } from './regras';
import { ehTV, notaTV, cbBrutoTV } from '@/logica/tv';
import type { Produto } from '@/logica/tipos';
import { FILTROS, OPCOES_NUM, POR_PAGINA, ICONE_TIPO, opcoesFiltros, filtrados, montarLista, valorNota } from '@/logica/filtros';
import { FILTROS_G, OPCOES_G, opcoesFiltrosG, filtradosG, ordemG } from '@/logica/ofertas';
import { cuponsDaLoja, precoComCupom, precoFinal, rotuloDesconto, descontoCupom, naoFuncionaramPara, type PrecoComCupom } from '@/logica/cupons';
import { secaoAtual, subAtual, itemAtual, nomeSel, itemCfg } from '@/logica/secoes';
import type { Pontuacao } from '@/logica/nota';
import { fmt1, fmtPol, reais, ni } from '@/logica/formato';

function Cartao({ n, fav, aberto, sel, novo, foraFiltro, aoSelecionar, aoFav, aoExp, children, topo, corpo }: {
  n: Produto; fav: boolean; aberto: boolean; sel: boolean; novo: boolean; foraFiltro: boolean; aoSelecionar: () => void; aoFav: () => void; aoExp: () => void;
  children?: React.ReactNode; topo: React.ReactNode; corpo: React.ReactNode;
}) {
  const d = n.descontoPct || 0;
  const borda = sel ? C.roxo : fav ? 'rgba(250,204,21,0.55)' : d >= 20 ? '#ec4899' : d > 0 ? 'rgba(251,146,60,0.35)' : C.borda;
  const fundo = sel ? 'rgba(28,24,48,0.97)' : d >= 20 ? 'rgba(40,20,30,0.96)' : 'rgba(255,255,255,0.04)';
  return (
    <Pressable onPress={aberto ? undefined : aoSelecionar} accessibilityRole="button" accessibilityState={{selected: sel}} testID="card"
      style={(estado) => { const hovered = (estado as {hovered?: boolean}).hovered; return [st.note, {borderColor: hovered && !sel ? 'rgba(167,139,250,0.45)' : borda, backgroundColor: fundo, borderWidth: sel || d >= 20 ? 1.5 : 1}]; }}>
      <Pressable onPress={aoFav} style={[st.redondo, {top: 10}, fav && {backgroundColor: 'rgba(250,204,21,0.18)', borderColor: 'rgba(250,204,21,0.6)'}]}
        accessibilityRole="button" accessibilityLabel={fav ? 'Remover dos favoritos' : 'Favoritar'} accessibilityState={{selected: fav}} testID="fav">{Icone.estrela(fav)}</Pressable>
      <Pressable onPress={aoExp} style={[st.redondo, {top: 52}]} accessibilityRole="button" accessibilityLabel={aberto ? 'Recolher informações' : 'Ver todas as informações'} accessibilityState={{expanded: aberto}} testID="expandir">
        {aberto ? Icone.menos() : Icone.mais()}</Pressable>
      {fav && foraFiltro ? <View style={st.tags}><Tag>★ favorito fora dos filtros atuais</Tag></View> : null}
      <View style={{flexDirection: 'row', gap: 12, alignItems: 'flex-start'}}>
        <Foto url={n.imagem} nome={n.nome} />
        <View style={{flex: 1, minWidth: 0}}>
          <View style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4}}>
            <View style={st.lojaTag}><T peso="negrito" style={{fontSize: 10.9}}>{n.loja || 'Dell.com'}</T></View>
            <T peso="negrito" style={st.linhaTag}>{topo}</T>
            {novo ? <Tag grad={['#f97316', '#ec4899']} cor="#fff">NOVO</Tag> : null}
          </View>
          <T peso="negrito" style={st.h3} testID="nomeProduto">{n.nome}</T>
        </View>
      </View>
      {corpo}
      {aberto ? <View style={st.expandido}>{children}</View> : null}
    </Pressable>
  );
}

/** Preço da loja e, ao lado, o preço com o cupom (confirmado em verde; "se participar" em azul). */
const Preco = ({ n, pc }: { n: Produto; pc?: PrecoComCupom }) => {
  const m = pc?.melhor, tz = pc?.talvez;
  const comCupom = m ? {v: m.a.estimado!, cod: m.c.codigo, ok: true, bonus: rotuloDesconto(m.a.d)} : tz ? {v: tz.estimado, cod: tz.c.codigo, ok: false, bonus: rotuloDesconto(descontoCupom(tz.c))} : null;
  if (!comCupom) return (
    <View style={st.preco}>
      <T peso="extra" style={{fontSize: 17.9}}>{n.preco || 'Preço não informado'}</T>
      {n.precoDe ? <T style={{color: C.fraco, fontSize: 12.5, textDecorationLine: 'line-through'}}>{n.precoDe}</T> : null}
      <BadgeDesc n={n} />
    </View>
  );
  return (
    <View style={st.precoDuplo} testID="precoDuplo">
      <View style={st.precoCol}>
        <T style={st.precoRot}>Preço na loja</T>
        <T peso="extra" style={{fontSize: 17.9}}>{n.precoNum ? reais(n.precoNum) : n.preco}</T>
        {/à vista/i.test(n.preco || '') ? <T style={{color: C.fraco, fontSize: 11.5}}>à vista</T> : null}
        {n.precoDe ? <T style={{color: C.fraco, fontSize: 12, textDecorationLine: 'line-through'}}>{n.precoDe}</T> : null}
      </View>
      <T style={{color: C.fraco, fontSize: 18, alignSelf: 'center'}}>→</T>
      <CaixaCupom {...comCupom} />
    </View>
  );
};
/** Quadro "Com cupom": tocar copia o código do cupom. */
function CaixaCupom({ v, cod, ok, bonus }: { v: number; cod?: string; ok: boolean; bonus: string }) {
  const {copiar} = useApp();
  const [copiado, setCopiado] = useState<'' | 'ok' | 'erro'>('');
  const cor = ok ? '#86efac' : '#7dd3fc';
  const tocar = async () => { setCopiado(await copiar(cod) ? 'ok' : 'erro'); setTimeout(() => setCopiado(''), 1800); };
  return (
    <Pressable onPress={tocar} accessibilityRole="button" accessibilityLabel={`Copiar o cupom ${cod || ''}`} testID="caixaCupom"
      style={({pressed}) => [st.precoCol, st.precoCupom, ok ? null : st.precoCupomTalvez, pressed && {opacity: 0.75}]}>
      <T style={[st.precoRot, {color: cor}]}>{ok ? 'Com cupom' : 'Com cupom (se valer)'}</T>
      <T peso="extra" style={{fontSize: 17.9, color: ok ? '#4ade80' : '#7dd3fc'}}>~{reais(v)}</T>
      {bonus ? <T peso="negrito" style={{color: cor, fontSize: 13}}>🏷️ {bonus}</T> : null}
      <T peso="extra" style={st.codigoMini}>{cod}</T>
      <T peso="negrito" style={{color: copiado === 'erro' ? '#fdba74' : cor, fontSize: 11.5}}>
        {copiado === 'ok' ? '✔ cupom copiado!' : copiado === 'erro' ? 'não consegui copiar' : '📋 toque para copiar'}</T>
    </Pressable>
  );
}
const TagVelho = ({ n }: { n: Produto }) => n.precoAntigo ? <Tag fundo="rgba(251,146,60,0.14)" cor="#fdba74">⚠ preço de coleta anterior</Tag> : null;

/** 👎 Não funcionou: a loja recusou o cupom no carrinho. Some deste produto e dos do mesmo tipo na mesma loja (fica guardado no aparelho). */
function NaoFuncionou({ codigo, n }: { codigo?: string; n: Produto }) {
  const {marcarNaoFuncionou} = useApp();
  if (!codigo) return null;
  return (
    <Pressable onPress={() => marcarNaoFuncionou(codigo, n)} accessibilityRole="button" accessibilityLabel={`Avisar que o cupom ${codigo} não funcionou`}
      testID="naoFuncionou" hitSlop={6} style={({pressed}) => [st.btnNaoFunc, pressed && {opacity: 0.7}]}>
      <T peso="negrito" style={{color: C.sub, fontSize: 11.8}}>Testou e o {codigo} não deu certo? Toque aqui 👎</T>
    </Pressable>
  );
}

/** Preço final com o melhor cupom que vale para o item (categoria, modelo e compra mínima conferidos). */
function VocePaga({ n, pc }: { n: Produto; pc?: PrecoComCupom }) {
  const {marcarNaoFuncionou} = useApp();
  const recusados = naoFuncionaramPara(n);
  if ((!pc || (!pc.melhor && !pc.talvez && !pc.talvezOutros.length)) && !recusados.length) return null;
  const m = pc?.melhor;
  return (
    <View style={st.vocePaga} testID="vocePaga">
      {m ? (
        <>
          <T style={{color: '#bbf7d0', fontSize: 13.2}}>💰 Use o cupom <T peso="extra" style={st.codigoMini}>{m.c.codigo}</T> ({rotuloDesconto(m.a.d)}) e economize <T peso="extra" style={{color: '#fff'}}>{reais((n.precoNum || 0) - (m.a.estimado || 0))}</T></T>
          <T style={{color: '#86efac', fontSize: 11.8}}>{m.e.link ? '✔ este produto está na página do cupom' : 'vale para este item'}{m.a.min ? ` · compra mínima ${reais(m.a.min)} ✔` : ''}{m.a.aviso ? ` · ${m.a.aviso}` : ''}</T>
          {m.a.condicoes?.length ? <T style={{color: '#fde68a', fontSize: 11.8}}>⚠ {m.a.condicoes.join(' · ')}{pc?.semCondicao ? ` — sem essa condição: ~${reais(pc.semCondicao.a.estimado)} com ${pc.semCondicao.c.codigo}` : ''}</T> : null}
          <NaoFuncionou codigo={m.c.codigo} n={n} />
        </>
      ) : null}
      {pc?.talvez ? (
        <>
          {m ? <T style={{color: '#a5f3fc', fontSize: 13.2}}>🔎 Pode ficar ainda mais barato: <T peso="extra" style={{color: '#fff'}}>~{reais(pc.talvez.estimado)}</T> com <T peso="extra" style={st.codigoMini}>{pc.talvez.c.codigo}</T></T>
            : <T style={{color: '#a5f3fc', fontSize: 13.2}}>🔎 Teste o cupom <T peso="extra" style={st.codigoMini}>{pc.talvez.c.codigo}</T> no carrinho ({rotuloDesconto(descontoCupom(pc.talvez.c))})</T>}
          <T style={{color: '#7dd3fc', fontSize: 11.8}}>economia de {reais((n.precoNum || 0) - pc.talvez.estimado)} · {pc.talvez.alerta ? pc.talvez.e.motivo : `vale só para itens selecionados${pc.talvez.provavel ? ', e o código cita este tipo de produto' : ''}`}</T>
          {pc.talvezOutros.length ? <T style={{color: '#7dd3fc', fontSize: 11.8}}>outros para testar: {pc.talvezOutros.map(x => `${x.c.codigo} (${rotuloDesconto(descontoCupom(x.c))} → ~${reais(x.estimado)})`).join(' · ')}</T> : null}
          <NaoFuncionou codigo={pc.talvez.c.codigo} n={n} />
        </>
      ) : null}
      {pc && !pc.talvez && pc.talvezOutros.length ? (
        <T style={{color: '#7dd3fc', fontSize: 11.8}}>🔎 Cupons de itens selecionados para testar no carrinho (pouco provável que valham para este item): {pc.talvezOutros.map(x => `${x.c.codigo} (${rotuloDesconto(descontoCupom(x.c))})`).join(' · ')}</T>
      ) : null}
      {recusados.length ? (
        <View style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6}}>
          <T style={{color: C.fraco, fontSize: 11.5}}>Você marcou que não funcionou: </T>
          {recusados.map(cod => (
            <Pressable key={cod} onPress={() => marcarNaoFuncionou(cod, n)} accessibilityRole="button" accessibilityLabel={`Desfazer: o cupom ${cod} voltar`}
              testID="desfazerNaoFuncionou" hitSlop={6}>
              <T peso="negrito" style={{color: C.sub, fontSize: 11.5, textDecorationLine: 'underline'}}>{cod} (desfazer)</T>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const CardPC = memo(function CardPC({ n, r, usaPreco, pcc, ...p }: { n: Produto; r?: Pontuacao; usaPreco: boolean; pcc?: PrecoComCupom; fav: boolean; aberto: boolean; sel: boolean; novo: boolean; foraFiltro: boolean; aoSelecionar: () => void; aoFav: () => void; aoExp: () => void }) {
  const topo = `${ICONE_TIPO[n.tipo || ''] || '💻'} ${n.marca && n.linha && !String(n.linha).includes(n.marca) && n.linha !== n.marca ? n.marca + ' · ' + n.linha : (n.linha || n.marca || '')}`;
  const corpo = (
    <>
      <View style={st.tags}>
        {r ? <TagCat cat={r.cat} /> : null}
        <TagPerfil n={n} />
        {n.gpuDedicada ? <Tag>🎮 {n.gpuModelo || 'GPU dedicada'}</Tag> : null}
        {n.pesoKg ? <Tag>⚖️ {String(n.pesoKg).replace('.', ',')} kg</Tag> : null}
        <TagVelho n={n} />
      </View>
      <T style={st.resumo}>{ni(n.cpuModelo || n.procFamilia)} · {n.ramGB ? n.ramGB + ' GB RAM' : 'RAM não informada'} · {ni(n.armazenamento)} SSD · {fmtPol(n.telaPol)}</T>
      <Preco n={n} pc={pcc} />
      <VocePaga n={n} pc={pcc} />
      {!r ? null : !usaPreco ? <Barra rotulo="Desempenho" valor={r.total} texto={`${fmt1(r.total)}/100`} />
        : r.cbFinal == null ? <Barra rotulo="Custo-benefício" valor={0} texto="sem preço" /> : <Barra rotulo="Custo-benefício" valor={r.cbFinal} texto={`${fmt1(r.cbFinal)}/100`} />}
      {r && r.rotulosEst.length ? <View style={st.tags}><Tag fundo="rgba(250,204,21,0.12)" cor="#fde68a" borda="rgba(250,204,21,0.35)">estimado: {r.rotulosEst.join(', ')}</Tag></View> : null}
    </>
  );
  return <Cartao n={n} {...p} topo={topo} corpo={corpo}><InfoPC n={n} noCard /></Cartao>;
});

const CardG = memo(function CardG({ n, nc, pcc, tv, ...p }: { n: Produto; nc: number; pcc?: PrecoComCupom; tv?: {nota: number; cb: number | null}; fav: boolean; aberto: boolean; sel: boolean; novo: boolean; foraFiltro: boolean; aoSelecionar: () => void; aoFav: () => void; aoExp: () => void }) {
  const marca = n.marca && n.marca !== 'Sem marca conhecida' ? n.marca : '';
  const fabricante = ['Sony', 'Microsoft', 'Nintendo', 'Valve'].includes(marca);
  const topo = `${n.secao === 'pecas' ? (itemCfg(n)?.icone || '🖥️') : n.sub === 'tvs' ? '📺' : n.sub === 'consoles' ? '🕹️' : '🎮'} ${n.original ? [marca, n.modelo].filter(Boolean).join(' · ') : (marca || 'outra marca') + (n.grupo ? ' · ' + n.modelo : '')}`;
  const corpo = (
    <>
      <View style={st.tags}>
        {n.original ? <Tag fundo="rgba(34,197,94,0.14)" cor="#86efac">{fabricante ? `✔ Original ${marca}` : `✔ Marca ${marca}`}</Tag>
          : <Tag fundo="rgba(56,189,248,0.13)" cor="#7dd3fc">{n.grupo ? 'Genérico / sem marca' : 'Compatível (outra marca)'}</Tag>}
        {n.edicao ? <Tag>{n.edicao}</Tag> : null}
        {tv && n.tvHz ? <Tag>⚡ {n.tvHz} Hz</Tag> : null}
        {tv && n.tvGame?.length ? <Tag fundo="rgba(139,92,246,0.14)" cor="#ddd6fe">🎮 {n.tvGame.join(' · ')}</Tag> : null}
        {tv && n.tvSistema ? <Tag>{n.tvSistema}</Tag> : null}
        {n.kit ? <Tag fundo="rgba(251,146,60,0.14)" cor="#fdba74">kit</Tag> : null}
        {nc ? <Tag fundo="rgba(34,211,238,0.12)" cor="#a5f3fc">🏷️ {nc} cupom(ns) da loja</Tag> : null}
        <TagVelho n={n} />
      </View>
      <Preco n={n} pc={pcc} />
      <VocePaga n={n} pc={pcc} />
      {tv ? <Barra rotulo="Nota para games" valor={tv.nota} texto={`${tv.nota}/100`} /> : null}
      {tv ? (tv.cb == null ? <Barra rotulo="Custo-benefício" valor={0} texto="sem preço" /> : <Barra rotulo="Custo-benefício" valor={tv.cb} texto={`${fmt1(tv.cb)}/100`} />) : null}
    </>
  );
  return <Cartao n={n} {...p} topo={topo} corpo={corpo}><InfoG n={n} noCard /></Cartao>;
});

function FiltrosPC({ colunas }: { colunas: number }) {
  const {pcs, notas, filtros: f, setFiltros, setFiltroSel, limparFiltros} = useApp();
  const op = useMemo(() => opcoesFiltros(pcs, notas), [pcs, notas]);
  const w = `${100 / colunas}%` as const;
  const caixa = (el: React.ReactNode, k: string, cheio?: boolean) => <View key={k} style={{width: cheio && colunas <= 2 ? '100%' : w, padding: 5}}>{el}</View>;
  return (
    <View style={st.filtros} testID="filtros">
      {FILTROS.map(x => caixa(<Select rotulo={x.rotulo} valor={f.sel[x.id] || ''} aoMudar={v => setFiltroSel(x.id, v)}
        opcoes={[['', x.todos], ...op[x.id].map(o => [o.v, `${o.v} (${o.n})`] as const)]} />, x.id)).slice(0, 7)}
      {caixa(<Select rotulo="RAM mínima" valor={f.fRam} opcoes={OPCOES_NUM.fRam} aoMudar={v => setFiltros({fRam: v})} />, 'fRam')}
      {caixa(<Select rotulo="Armazenamento mínimo" valor={f.fArm} opcoes={OPCOES_NUM.fArm} aoMudar={v => setFiltros({fArm: v})} />, 'fArm')}
      {FILTROS.slice(7).map(x => caixa(<Select rotulo={x.rotulo} valor={f.sel[x.id] || ''} aoMudar={v => setFiltroSel(x.id, v)}
        opcoes={[['', x.todos], ...op[x.id].map(o => [o.v, `${o.v} (${o.n})`] as const)]} />, x.id))}
      {caixa(<Select rotulo="GPU dedicada" valor={f.fGpuDed} opcoes={OPCOES_NUM.fGpuDed} aoMudar={v => setFiltros({fGpuDed: v})} />, 'fGpuDed')}
      {caixa(<Select rotulo="Peso até" valor={f.fPeso} opcoes={OPCOES_NUM.fPeso} aoMudar={v => setFiltros({fPeso: v})} />, 'fPeso')}
      {caixa(<Select rotulo="Preço até (R$)" valor={f.fPreco} opcoes={OPCOES_NUM.fPreco} aoMudar={v => setFiltros({fPreco: v})} />, 'fPreco')}
      {caixa(<Select rotulo="Desconto mínimo" valor={f.fDescMin} opcoes={OPCOES_NUM.fDescMin} aoMudar={v => setFiltros({fDescMin: v})} />, 'fDescMin')}
      {caixa(<Select rotulo="Ordenar" valor={f.fOrdem} opcoes={OPCOES_NUM.fOrdem} aoMudar={v => setFiltros({fOrdem: v as typeof f.fOrdem})} />, 'fOrdem')}
      {caixa(<Check rotulo="Custo-benefício (considerar o preço)" valor={f.fCB} aoMudar={v => setFiltros({fCB: v})} style={colunas > 2 ? {paddingTop: 18} : {paddingVertical: 3}} />, 'fCB', true)}
      {caixa(<Check rotulo="Só promoções acima de 20%" valor={f.fPromo20} aoMudar={v => setFiltros({fPromo20: v})} style={colunas > 2 ? {paddingTop: 18} : {paddingVertical: 3}} />, 'fPromo20', true)}
      {caixa(<Botao tipo="contorno" titulo="Limpar filtros" onPress={limparFiltros} style={{marginTop: 14}} />, 'limpar', true)}
    </View>
  );
}

function FiltrosG({ colunas, base, tv }: { colunas: number; base: Produto[]; tv: boolean }) {
  const {filtrosG: f, setFiltrosG, setFiltroSelG, limparFiltrosG} = useApp();
  const op = useMemo(() => opcoesFiltrosG(base), [base]);
  const w = `${100 / colunas}%` as const;
  const caixa = (el: React.ReactNode, k: string, cheio?: boolean) => <View key={k} style={{width: cheio && colunas <= 2 ? '100%' : w, padding: 5}}>{el}</View>;
  return (
    <View style={st.filtros} testID="filtrosG">
      {FILTROS_G.filter(x => op[x.id].length).map(x => caixa(<Select rotulo={x.rotulo} valor={f.sel[x.id] || ''} aoMudar={v => setFiltroSelG(x.id, v)}
        opcoes={[['', x.todos], ...op[x.id].map(o => [o.v, `${o.v} (${o.n})`] as const)]} />, x.id))}
      {caixa(<Select rotulo="Preço até (R$)" valor={f.gPreco} opcoes={OPCOES_G.gPreco} aoMudar={v => setFiltrosG({gPreco: v})} />, 'gPreco')}
      {tv ? caixa(<Select rotulo="Ordenar" valor={ordemG(f, true)} opcoes={OPCOES_G.gOrdemTV} aoMudar={v => setFiltrosG({gOrdemTV: v as typeof f.gOrdemTV})} />, 'gOrdemTV')
        : caixa(<Select rotulo="Ordenar" valor={ordemG(f)} opcoes={OPCOES_G.gOrdem} aoMudar={v => setFiltrosG({gOrdem: v as typeof f.gOrdem})} />, 'gOrdem')}
      {caixa(<Check rotulo="Só originais / de marca" valor={f.gOriginal} aoMudar={v => setFiltrosG({gOriginal: v})} style={colunas > 2 ? {paddingTop: 18} : {paddingVertical: 3}} />, 'gOriginal', true)}
      {caixa(<Check rotulo="Esconder kits (com jogo, base…)" valor={f.gSemKit} aoMudar={v => setFiltrosG({gSemKit: v})} style={colunas > 2 ? {paddingTop: 18} : {paddingVertical: 3}} />, 'gSemKit', true)}
      {caixa(<Botao tipo="contorno" titulo="Limpar filtros" onPress={limparFiltrosG} style={{marginTop: 14}} />, 'limpar', true)}
    </View>
  );
}

/** Atalho de ordem acima da lista: pelo preço com cupom ou pelo preço da loja (sem cupom), do mais barato ao mais caro. */
function OrdemRapida({ pc, tv }: { pc: boolean; tv: boolean }) {
  const {filtros, setFiltros, filtrosG, setFiltrosG} = useApp();
  const atual = pc ? filtros.fOrdem : ordemG(filtrosG, tv);
  const mudar = (v: 'cupom' | 'asc') => pc ? setFiltros({fOrdem: v}) : tv ? setFiltrosG({gOrdemTV: v}) : setFiltrosG({gOrdem: v});
  const chip = (v: 'cupom' | 'asc', rotulo: string) => (
    <Pressable key={v} onPress={() => mudar(v)} accessibilityRole="button" accessibilityState={{selected: atual === v}} testID={`ordem-${v}`}
      style={({pressed}) => [st.chipOrdem, atual === v && st.chipOrdemOn, pressed && {opacity: 0.75}]}>
      <T peso={atual === v ? 'extra' : 'negrito'} style={{fontSize: 12.5, color: atual === v ? '#fff' : C.sub}}>{rotulo}</T>
    </Pressable>
  );
  return (
    <View style={{paddingHorizontal: 12, paddingTop: 10, gap: 6}} testID="ordemRapida">
      <T style={{fontSize: 12.5, color: C.fraco}}>Do mais barato para o mais caro:</T>
      <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
        {chip('cupom', '💰 Com cupom')}
        {chip('asc', '🏷️ Sem cupom (preço da loja)')}
      </View>
    </View>
  );
}

export function ColunaLista({ largura, aoSelecionar }: { largura: number; aoSelecionar: (id: string) => void }) {
  const app = useApp();
  const {sel, pcs, jogos, notas, ofertas, prodSel, favs, expandidos, selecionadoId, novos, limite, setLimite, filtros, filtrosG, dados, alternarFav, alternarExp} = app;
  const {width} = useWindowDimensions();
  const s = secaoAtual(sel), sb = subAtual(sel), it = itemAtual(sel);
  const ehSubTV = s.id === 'games' && sb.id === 'tvs';
  const pc = s.id === 'computadores' && sb.id === 'todos';
  const colFiltros = width <= 500 ? 2 : Math.max(2, Math.min(6, Math.floor(largura / 165)));
  const grade = width > 700 ? 2 : 1;

  // preço com o melhor cupom que vale, para todos os produtos da seleção (card e ordenação "Menor preço com cupom")
  const cupomPor = useMemo(() => {
    const m = new Map<string, PrecoComCupom>();
    for (const n of (pc ? pcs : prodSel)) if (n.precoNum) m.set(n.id, precoComCupom(dados.cupons, n));
    return m;
  }, [pc, pcs, prodSel, dados.cupons]);
  const lista = useMemo(() => {
    if (sb.emBreve) return null;
    const pf = (n: Produto) => precoFinal(cupomPor.get(n.id), n);
    if (pc) {
      const l = filtrados(pcs, notas, filtros, pf);
      return {l, total: pcs, ...montarLista(pcs, l, favs, limite, (a, b) => valorNota(b, notas, filtros.fCB) - valorNota(a, notas, filtros.fCB))};
    }
    const l = filtradosG(prodSel, ofertas.notas, {...filtrosG, gOrdem: ordemG(filtrosG, ehSubTV)}, pf);
    return {l, total: prodSel, ...montarLista(prodSel, l, favs, limite)};
  }, [sb.emBreve, pc, pcs, notas, filtros, favs, limite, prodSel, ofertas, filtrosG, cupomPor, ehSubTV]);
  const baseG = prodSel.length || sel.secao !== 'games' ? prodSel : jogos.filter(n => n.secao === 'games');
  // TVs: nota para games e custo-benefício (0–100, a melhor TV da lista = 100)
  const notaTVPor = useMemo(() => {
    const m = new Map<string, {nota: number; cb: number | null}>();
    if (!ehSubTV) return m;
    const pf = (n: Produto) => precoFinal(cupomPor.get(n.id), n);
    const cbs = prodSel.filter(ehTV).map(n => [n, n.precoNum ? cbBrutoTV(n, pf(n)) : null] as const);
    const max = Math.max(1e-9, ...cbs.map(([, c]) => c || 0));
    for (const [n, c] of cbs) m.set(n.id, {nota: notaTV(n).total, cb: c == null ? null : Math.round(c / max * 1000) / 10});
    return m;
  }, [ehSubTV, prodSel, cupomPor]);

  const titulo = `${it ? it.icone : sb.emBreve ? sb.icone : s.icone} ${nomeSel(sel)}`;
  const cont = !lista ? '' : `${lista.l.length} de ${lista.total.length}` + (lista.favoritos.length ? ` · ★ ${lista.favoritos.length}` + (pc && lista.foraFiltro ? ` (${lista.foraFiltro} fora dos filtros)` : '') : '');
  const itens = lista ? [...lista.favoritos, ...lista.mostrados] : [];

  const props = (n: Produto) => ({fav: favs.has(n.id), aberto: expandidos.has(n.id), sel: n.id === selecionadoId, novo: novos.has('n:' + n.id),
    foraFiltro: !!lista && !lista.noFiltro.has(n.id), aoSelecionar: () => aoSelecionar(n.id), aoFav: () => alternarFav(n.id), aoExp: () => alternarExp(n.id)});

  return (
    <View>
      <View style={st.h2}><T peso="extra" style={{fontSize: 16}}>{titulo} <T peso="semi" style={{fontSize: 12, color: C.sub}} testID="contNotes">{cont}</T></T></View>
      {pc ? <FiltrosPC colunas={colFiltros} /> : !sb.emBreve ? <FiltrosG colunas={colFiltros} base={baseG} tv={ehSubTV} /> : null}
      {pc ? <Recolhivel titulo="ℹ️ Como a nota é calculada" style={st.regras}><RegrasPC pcs={pcs} notas={notas} /></Recolhivel>
        : ehSubTV ? <Recolhivel titulo="ℹ️ Como a nota das TVs é calculada" style={st.regras}><RegrasTV /></Recolhivel>
        : !sb.emBreve ? <Recolhivel titulo="ℹ️ Sobre os preços" style={st.regras}><SobreG /></Recolhivel> : null}
      {!sb.emBreve ? <OrdemRapida pc={pc} tv={ehSubTV} /> : null}
      <View style={{padding: 12, flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6}} testID="listaNotes">
        {sb.emBreve ? <T style={st.vazio}>{sb.icone} {sb.nome} — em breve. A estrutura do card já está pronta; falta escolher quais produtos buscar.</T>
          : !itens.length ? <T style={st.vazio}>{pc ? 'Nenhum computador com esses filtros. Clique em "Limpar filtros".'
            : `Nenhuma oferta com esses filtros${lista!.total.length ? '. Clique em "Limpar filtros" (ou desmarque "Só originais").' : ' ainda. Toque em ⟳ para buscar nas lojas.'}`}</T>
          : itens.map(n => (
            <View key={n.id} style={{width: grade === 2 && !expandidos.has(n.id) ? '50%' : '100%', paddingHorizontal: 6}}>
              {pc ? <CardPC n={n} r={notas.get(n.id)} usaPreco={filtros.fCB} pcc={cupomPor.get(n.id)} {...props(n)} />
                : <CardG n={n} nc={cuponsDaLoja(dados.cupons, n).length} pcc={cupomPor.get(n.id)} tv={notaTVPor.get(n.id)} {...props(n)} />}
            </View>
          ))}
        {lista && lista.faltam > 0 ? (
          <View style={st.mais}>
            <Botao tipo="contorno" titulo={`Mostrar mais ${Math.min(POR_PAGINA, lista.faltam)}`} onPress={() => setLimite(limite + POR_PAGINA)} style={{minWidth: 220}} />
            <Meta>Mostrando {lista.mostrados.length} de {lista.resto}</Meta>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  vocePaga: {marginTop: 8, borderWidth: 1, borderColor: 'rgba(34,197,94,0.35)', backgroundColor: 'rgba(34,197,94,0.08)', borderRadius: 10, paddingVertical: 7, paddingHorizontal: 10, gap: 2},
  chipOrdem: {borderWidth: 1, borderColor: C.borda, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12},
  chipOrdemOn: {borderColor: 'rgba(139,92,246,0.8)', backgroundColor: 'rgba(139,92,246,0.25)'},
  btnNaoFunc: {alignSelf: 'flex-start', borderWidth: 1, borderColor: C.borda, backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10, marginTop: 2},
  codigoMini: {fontFamily: F.mono, fontSize: 12.5, color: '#a5f3fc'},
  h2: {paddingVertical: 15, paddingHorizontal: 18, borderBottomWidth: 1, borderColor: C.borda},
  filtros: {paddingVertical: 9, paddingHorizontal: 11, borderBottomWidth: 1, borderColor: C.borda, flexDirection: 'row', flexWrap: 'wrap', backgroundColor: 'rgba(0,0,0,0.18)'},
  regras: {marginTop: 12, marginHorizontal: 14},
  note: {position: 'relative', borderRadius: RAIO, paddingTop: 14, paddingBottom: 14, paddingLeft: 15, paddingRight: 52, marginBottom: 12},
  redondo: {position: 'absolute', right: 10, width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: C.bordaForte, backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center', justifyContent: 'center', zIndex: 2},
  tags: {flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginVertical: 7},
  lojaTag: {backgroundColor: 'rgba(255,255,255,0.1)', paddingVertical: 2, paddingHorizontal: 9, borderRadius: 999, marginRight: 2},
  linhaTag: {fontSize: 10.9, color: C.dellEsc, textTransform: 'uppercase', letterSpacing: 0.6, flexShrink: 1},
  h3: {fontSize: 15.2, lineHeight: 20.5, marginTop: 4, marginBottom: 6},
  resumo: {fontSize: 12.6, color: C.sub, lineHeight: 18.3},
  preco: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8},
  precoDuplo: {flexDirection: 'row', alignItems: 'stretch', gap: 6, marginTop: 8},
  precoCol: {flex: 1, gap: 1, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: C.borda},
  precoRot: {color: C.fraco, fontSize: 11.5},
  precoCupom: {borderColor: 'rgba(34,197,94,0.45)', backgroundColor: 'rgba(34,197,94,0.10)'},
  precoCupomTalvez: {borderColor: 'rgba(56,189,248,0.45)', backgroundColor: 'rgba(56,189,248,0.08)', borderStyle: 'dashed'},
  expandido: {marginTop: 12, borderTopWidth: 1, borderStyle: 'dashed', borderColor: C.bordaForte, paddingTop: 12},
  vazio: {color: C.sub, textAlign: 'center', paddingVertical: 34, paddingHorizontal: 16, fontSize: 14.4, width: '100%'},
  mais: {width: '100%', alignItems: 'center', gap: 8, paddingTop: 10, paddingBottom: 16},
});
