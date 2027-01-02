"""Trava de qualidade antes de publicar a coleta agendada no ramo dados-coleta.

Uso (no GitHub Actions):  python -m coleta.checar_publicacao /tmp/base/dados.json /tmp/base/novo.json [--forcar]

- Erro real (o novo JSON não abre, não é um objeto ou não tem produtos): sai com código 1, o passo falha e nada é
  publicado, nem com --forcar.
- Queda grande (produtos caíram mais de QUEDA_PRODUTOS ou cupons ativos mais de QUEDA_CUPONS em relação à última
  publicação): NÃO falha o passo (senão chegaria um e-mail de falha a cada 30 min). Emite um aviso (::warning::) e grava
  publicar=false em $GITHUB_OUTPUT; o passo "Publicar" só roda com publicar=true. Com --forcar (execução manual com
  "forcar" marcado) publica mesmo assim, com o aviso.
- Os cupons ativos da base são recontados com a mesma regra de hoje (orquestrador._cupons): cupom que venceu pela data ou
  pela regra dos 45 dias desde a última publicação não conta como queda (senão, num dia em que metade dos cupons vence,
  a trava bloquearia para sempre, já que a base só muda quando publica).
Base ausente ou ilegível (primeira publicação) não bloqueia: só o novo precisa estar bom.
"""
import json
import os
import sys

from .orquestrador import _cupons
from .util import agora

QUEDA_PRODUTOS = 0.30
QUEDA_CUPONS = 0.50


def _contar(d, hoje=None):
    produtos = d.get('produtos') if isinstance(d.get('produtos'), list) else []
    cupons = [c for c in (d.get('cupons') if isinstance(d.get('cupons'), list) else []) if isinstance(c, dict)]
    if hoje is not None:
        cupons = _cupons(cupons, hoje)   # copia cada cupom: não mexe no dict lido
    ativos = sum(1 for c in cupons if c.get('ativo') is not False)
    return len(produtos), ativos


def _ler(caminho):
    with open(caminho, encoding='utf-8') as f:
        return json.load(f)


def fatal(novo):
    """Erro que barra a publicação sempre (mesmo forçada). None se o novo está utilizável."""
    if not isinstance(novo, dict):
        return 'o novo dados.json não é um objeto JSON'
    if _contar(novo)[0] == 0:
        return 'o novo dados.json não tem nenhum produto'
    return None


def checar(base, novo, hoje=None):
    """base, novo: dicts já lidos (base pode ser None). Devolve a lista de problemas (vazia = pode publicar).
    hoje: data para recontar os cupons ativos das duas versões com a regra atual (padrão: agora())."""
    erro = fatal(novo)
    if erro:
        return [erro]
    hoje = hoje or agora()
    np_, nc = _contar(novo, hoje)
    problemas = []
    if isinstance(base, dict):
        bp, bc = _contar(base, hoje)
        if bp and np_ < bp * (1 - QUEDA_PRODUTOS):
            problemas.append(f'produtos caíram de {bp} para {np_} ({(bp - np_) / bp:.0%}; limite {QUEDA_PRODUTOS:.0%})')
        if bc and nc < bc * (1 - QUEDA_CUPONS):
            problemas.append(f'cupons ativos caíram de {bc} para {nc} ({(bc - nc) / bc:.0%}; limite {QUEDA_CUPONS:.0%})')
    return problemas


def _saida(publicar, motivo=''):
    """Grava publicar=true/false e motivo=<uma linha> em $GITHUB_OUTPUT (o passo seguinte abre/fecha o aviso no GitHub)."""
    caminho = os.environ.get('GITHUB_OUTPUT')
    if caminho:
        motivo = ' '.join(str(motivo).split())[:500]
        with open(caminho, 'a', encoding='utf-8') as f:
            f.write(f'publicar={"true" if publicar else "false"}\n')
            f.write(f'motivo={motivo}\n')


def main(argv, hoje=None):
    forcar = '--forcar' in argv
    argv = [a for a in argv if a != '--forcar']
    if len(argv) != 3:
        print('uso: python -m coleta.checar_publicacao BASE.json NOVO.json [--forcar]')
        return 2
    try:
        novo = _ler(argv[2])
    except (OSError, ValueError) as e:
        print(f'::error::NÃO PUBLICADO: o novo dados.json é inválido ou não existe ({e}). A versão anterior continua no ar.')
        _saida(False, f'o arquivo da coleta nova é inválido ou não existe ({e})')
        return 1
    erro = fatal(novo)
    if erro:
        print(f'::error::NÃO PUBLICADO: {erro}. A versão anterior continua no ar.')
        _saida(False, erro)
        return 1
    try:
        base = _ler(argv[1])
    except (OSError, ValueError) as e:
        print(f'aviso: base anterior ilegível ({e}); conferindo só o novo')
        base = None
    hoje = hoje or agora()
    problemas = checar(base, novo, hoje)
    np_, nc = _contar(novo, hoje)
    bp, bc = _contar(base, hoje) if isinstance(base, dict) else (None, None)
    print(f'base: {bp} produtos, {bc} cupons ativos (recontados com a regra de hoje) | novo: {np_} produtos, {nc} cupons ativos')
    if problemas and not forcar:
        print('::warning::NÃO PUBLICADO: ' + '; '.join(problemas) + '. A versão anterior continua no ar. '
              'Para publicar assim mesmo: Actions > Coleta agendada > Run workflow com "forcar" marcado.')
        _saida(False, '; '.join(problemas))
        return 0
    if problemas:
        print('::warning::PUBLICADO À FORÇA (forcar=true) apesar de: ' + '; '.join(problemas) + '.')
    else:
        print('ok: pode publicar')
    _saida(True, ('publicado à força apesar de: ' + '; '.join(problemas)) if problemas else '')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
