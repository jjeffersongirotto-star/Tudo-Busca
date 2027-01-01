"""Diagnóstico: roda a coleta com tracemalloc e mostra quem segura memória no pico."""
import asyncio, json, logging, sys, threading, time, tracemalloc
sys.path.insert(0, '.')
logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
logging.getLogger('httpx').setLevel(logging.WARNING)
tracemalloc.start(8)
from coleta import orquestrador
from coleta.banco import Banco
pico = [0]
def vigia():
    while True:
        time.sleep(2)
        cur, _ = tracemalloc.get_traced_memory()
        if cur > pico[0] * 1.08:
            pico[0] = cur
            snap = tracemalloc.take_snapshot().filter_traces([tracemalloc.Filter(False, tracemalloc.__file__)])
            print(f'PICO {time.strftime("%H:%M:%S")} {cur/1e6:.0f} MB', flush=True)
            for st in snap.statistics('traceback')[:8]:
                print(f'  {st.size/1e6:7.1f} MB n={st.count}', ' <- '.join(f'{f.filename.split("/")[-1]}:{f.lineno}' for f in st.traceback[::-1][:7]), flush=True)
threading.Thread(target=vigia, daemon=True).start()
d = json.load(open(sys.argv[1], encoding='utf-8'))
banco = Banco(sys.argv[1].replace('dados.json', 'banco.json'))
print(f'BASE {tracemalloc.get_traced_memory()[0]/1e6:.0f} MB', flush=True)
novo, r = asyncio.run(orquestrador.executar(d, banco=banco))
print('FIM', r['produtos'], tracemalloc.get_traced_memory()[1]/1e6, 'MB pico', flush=True)
