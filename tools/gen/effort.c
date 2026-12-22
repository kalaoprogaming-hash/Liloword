/* Liloword · effort d'un niveau pour un joueur simulé (programmation dynamique exacte, sans tirage au hasard).
 *
 * Le joueur simulé avance mot par mot dans le dictionnaire complet (prénoms et noms compris) :
 *   - il ne revient pas sur le mot qu'il vient de quitter ;
 *   - il préfère les mots qu'il connaît (poids « familiarité », d'après la fréquence du mot)
 *     et ceux qui mettent une lettre de plus à sa place : poids × exp(BETA × (lettres bien placées gagnées)) ;
 *   - quand le mot d'arrivée est à une lettre, il le voit 92 fois sur 100 ;
 *   - dans une impasse, il annule (sauf niveau « sans annulation » : la partie est perdue).
 * Règles prises en compte : case verrouillée (lock = position qui ne peut pas changer), mot interdit (forbid :
 * l'arrivée, tant que le mot imposé n'est pas passé), sans annulation.
 *
 * Entrée (stdin) :
 *   L N            puis N lignes « MOT familiarité »
 *   Q              puis Q lignes « cible départ lock forbid sansAnnuler objectif M complet »  (indices de mots ; -1 = rien)
 * Sortie : une ligne par requête.
 *   complet = 1 : S1 … SM (probabilité d'avoir atteint la cible en k coups au plus), puis F1 … FM (bloqué en k coups au plus) ;
 *   complet = 0 : pour objectif + 2, 3, 4, 5, 6 et 12 coups permis : A (coups joués par essai) et P (probabilité de gagner).
 *
 *   gcc -O3 -march=native -o effort effort.c -lm
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define BETA 1.6
#define SEE 0.92
#define KMAX 64

static int L, N, Q;
static char (*W)[8];
static double *fam;
static int *deg, **nb, **rev, *base;
static int S;   /* nombre d'états : (mot, précédent) avec précédent = aucun ou un voisin */

typedef struct { int target, start, lock, forbid, noundo, par, M, full, idx; } Query;

static int cmpq(const void *a, const void *b) {
  const Query *x = a, *y = b;
  if (x->target != y->target) return x->target - y->target;
  if (x->lock != y->lock) return x->lock - y->lock;
  if (x->forbid != y->forbid) return x->forbid - y->forbid;
  return x->noundo - y->noundo;
}

typedef struct { char k[8]; int w; } Pat;
static int cmpp(const void *a, const void *b) { return strcmp(((const Pat *)a)->k, ((const Pat *)b)->k); }

int main(void) {
  if (scanf("%d %d", &L, &N) != 2) return 1;
  W = malloc(sizeof(*W) * N);
  fam = malloc(sizeof(double) * N);
  for (int i = 0; i < N; i++) if (scanf("%7s %lf", W[i], &fam[i]) != 2) return 1;

  /* voisins : mots qui ne diffèrent que d'une lettre (tri par motif « mot avec un trou ») */
  deg = calloc(N, sizeof(int));
  nb = malloc(sizeof(int *) * N);
  rev = malloc(sizeof(int *) * N);
  {
    Pat *p = malloc(sizeof(Pat) * (size_t)N * L);
    int np = 0;
    for (int i = 0; i < N; i++)
      for (int j = 0; j < L; j++) { memcpy(p[np].k, W[i], 8); p[np].k[j] = '_'; p[np].w = i; np++; }
    qsort(p, np, sizeof(Pat), cmpp);
    int *cap = calloc(N, sizeof(int));
    for (int i = 0; i < N; i++) { cap[i] = 8; nb[i] = malloc(sizeof(int) * cap[i]); }
    for (int a = 0; a < np;) {
      int b = a;
      while (b < np && !strcmp(p[a].k, p[b].k)) b++;
      for (int x = a; x < b; x++)
        for (int y = a; y < b; y++) if (x != y) {
          int u = p[x].w, v = p[y].w;
          if (deg[u] == cap[u]) { cap[u] *= 2; nb[u] = realloc(nb[u], sizeof(int) * cap[u]); }
          nb[u][deg[u]++] = v;
        }
      a = b;
    }
    free(p); free(cap);
  }
  base = malloc(sizeof(int) * (N + 1));
  S = 0;
  for (int i = 0; i < N; i++) { base[i] = S; S += 1 + deg[i]; }
  base[N] = S;
  for (int u = 0; u < N; u++) {
    rev[u] = malloc(sizeof(int) * (deg[u] ? deg[u] : 1));
    for (int j = 0; j < deg[u]; j++) {
      int v = nb[u][j], r = -1;
      for (int t = 0; t < deg[v]; t++) if (nb[v][t] == u) { r = t; break; }
      rev[u][j] = r;   /* u est le r-ième voisin de v */
    }
  }

  if (scanf("%d", &Q) != 1) return 1;
  Query *qs = malloc(sizeof(Query) * (Q ? Q : 1));
  for (int i = 0; i < Q; i++) {
    if (scanf("%d %d %d %d %d %d %d %d", &qs[i].target, &qs[i].start, &qs[i].lock, &qs[i].forbid, &qs[i].noundo, &qs[i].par, &qs[i].M, &qs[i].full) != 8) return 1;
    if (qs[i].M > KMAX) qs[i].M = KMAX;
    qs[i].idx = i;
  }
  double **outS = malloc(sizeof(double *) * (Q ? Q : 1)), **outF = malloc(sizeof(double *) * (Q ? Q : 1));
  Query *sorted = malloc(sizeof(Query) * (Q ? Q : 1));
  memcpy(sorted, qs, sizeof(Query) * Q);
  qsort(sorted, Q, sizeof(Query), cmpq);

  /* transitions d'un groupe (même cible, même verrou, même mot interdit, même règle d'annulation) */
  int *toff = malloc(sizeof(int) * (S + 1));
  int tcap = 1 << 20, *tnext = malloc(sizeof(int) * tcap);
  double *tp = malloc(sizeof(double) * tcap), *pfail = malloc(sizeof(double) * S);
  double *A = malloc(sizeof(double) * S), *B = malloc(sizeof(double) * S), *FA = malloc(sizeof(double) * S), *FB = malloc(sizeof(double) * S);
  char *goal = malloc(N);
  int *match = malloc(sizeof(int) * N);
  double *wt = malloc(sizeof(double) * 4096);
  int *cand = malloc(sizeof(int) * 4096), *candj = malloc(sizeof(int) * 4096);

  for (int g0 = 0; g0 < Q;) {
    int g1 = g0;
    while (g1 < Q && !cmpq(&sorted[g0], &sorted[g1])) g1++;
    Query G = sorted[g0];
    int Mx = 0;
    for (int i = g0; i < g1; i++) if (sorted[i].M > Mx) Mx = sorted[i].M;
    const char *tw = W[G.target];
    for (int i = 0; i < N; i++) {
      int m = 0;
      for (int j = 0; j < L; j++) m += W[i][j] == tw[j];
      match[i] = m;
      goal[i] = i == G.target;
    }
    /* table des transitions */
    int nt = 0;
    for (int u = 0; u < N; u++) {
      for (int s = 0; s <= deg[u]; s++) {   /* s = 0 : pas de mot précédent ; s > 0 : venu du (s-1)-ième voisin */
        int id = base[u] + s, prev = s ? nb[u][s - 1] : -1;
        toff[id] = nt;
        pfail[id] = 0;
        if (goal[u]) continue;
        int nc = 0, hasGoal = -1;
        for (int j = 0; j < deg[u]; j++) {
          int v = nb[u][j];
          if (v == prev || v == G.forbid) continue;
          if (G.lock >= 0 && W[v][G.lock] != W[u][G.lock]) continue;
          if (nc >= 4096) break;
          cand[nc] = v; candj[nc] = j;
          if (goal[v]) hasGoal = nc;
          wt[nc] = fam[v] * exp(BETA * (match[v] - match[u]));
          nc++;
        }
        if (nt + nc + 2 > tcap) { tcap *= 2; tnext = realloc(tnext, sizeof(int) * tcap); tp = realloc(tp, sizeof(double) * tcap); }
        if (!nc) {
          if (G.noundo || prev < 0) pfail[id] = 1;
          else {   /* impasse : on annule et on revient au mot précédent, sans reprendre celui-ci tout de suite */
            tnext[nt] = base[prev] + 1 + rev[u][s - 1]; tp[nt] = 1; nt++;
          }
          continue;
        }
        double tot = 0, others = 0;
        for (int c = 0; c < nc; c++) { tot += wt[c]; if (c != hasGoal) others += wt[c]; }
        for (int c = 0; c < nc; c++) {
          double pr;
          if (hasGoal >= 0) pr = c == hasGoal ? (others > 0 ? SEE : 1.0) : (1 - SEE) * wt[c] / others;
          else pr = wt[c] / tot;
          tnext[nt] = base[cand[c]] + 1 + rev[u][candj[c]];
          tp[nt] = pr;
          nt++;
        }
      }
    }
    toff[S] = nt;
    /* S_k : atteint en k coups au plus ; F_k : bloqué en k coups au plus */
    for (int u = 0; u < N; u++) for (int s = 0; s <= deg[u]; s++) { A[base[u] + s] = goal[u] ? 1 : 0; FA[base[u] + s] = 0; }
    for (int i = g0; i < g1; i++) {
      outS[sorted[i].idx] = calloc(sorted[i].M + 1, sizeof(double));
      outF[sorted[i].idx] = calloc(sorted[i].M + 1, sizeof(double));
    }
    for (int k = 1; k <= Mx; k++) {
      for (int u = 0; u < N; u++) {
        for (int s = 0; s <= deg[u]; s++) {
          int id = base[u] + s;
          if (goal[u]) { B[id] = 1; FB[id] = 0; continue; }
          double a = 0, f = pfail[id];
          for (int t = toff[id]; t < toff[id + 1]; t++) { a += tp[t] * A[tnext[t]]; f += tp[t] * FA[tnext[t]]; }
          B[id] = a; FB[id] = f;
        }
      }
      double *x = A; A = B; B = x; x = FA; FA = FB; FB = x;
      for (int i = g0; i < g1; i++) if (k <= sorted[i].M) {
        int id = base[sorted[i].start];
        outS[sorted[i].idx][k] = A[id];
        outF[sorted[i].idx][k] = FA[id];
      }
    }
    g0 = g1;
  }
  static const int SLACK[6] = { 2, 3, 4, 5, 6, 12 };
  for (int i = 0; i < Q; i++) {
    double *Sv = outS[i], *Fv = outF[i];
    if (qs[i].full) {
      for (int k = 1; k <= qs[i].M; k++) printf(k > 1 ? " %.6g" : "%.6g", Sv[k]);
      for (int k = 1; k <= qs[i].M; k++) printf(" %.6g", Fv[k]);
    } else {
      for (int j = 0; j < 6; j++) {
        int M = qs[i].par + SLACK[j];
        if (M > qs[i].M) M = qs[i].M;
        double A = 0;
        for (int k = 0; k < M; k++) A += 1 - (k ? Sv[k] + Fv[k] : 0);
        printf(j ? " %.5g %.5g" : "%.5g %.5g", A, Sv[M]);
      }
    }
    printf("\n");
  }
  return 0;
}
