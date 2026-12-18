"""Extrait (comme données, sans exécuter le paquet) les listes de prénoms et de noms de famille avec leur fréquence."""
import json, re, sys
src = open(sys.argv[1], encoding='utf-8', errors='replace').read()
out = {}
for var in ('noms_default', 'prenoms_default'):
    i = src.index('var ' + var + ' = [')
    j = src.index('\n];', i)
    block = src[i:j]
    pairs = re.findall(r'value:\s*"([^"]*)",\s*freq:\s*([0-9.e+-]+)', block)
    out[var] = [(v, float(f)) for v, f in pairs]
    print(var, len(pairs), 'exemples :', pairs[:3], '...', sorted(out[var], key=lambda p: -p[1])[:12])
# en-tête de section (commentaires // data/...)
print(re.findall(r'// (data/[\w.]+)', src))
json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'))
