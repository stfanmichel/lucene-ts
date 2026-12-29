# Feuille de route : lire des index Lucene 4.x / 5.x

Priorité décidée avec l'utilisateur (2026-11-22) : **lire** des index existants créés par Lucene Java 4 ou 5 ; l'écriture
(IndexWriter, merges, codecs en écriture) vient après. Cible : le comportement de Lucene 5.2.1 (core + backward-codecs).

## Matériau de test
- Des index réels de 4.0 à 5.1 sont fournis par l'arbre Java : `backward-codecs/src/test/org/apache/lucene/index/index.*.zip`
  (4.0.0.2, 4.2.0/4.2.1, 4.3.0, 4.9.1, 4.10.0, 5.0.0, 5.1.0, cfs et nocfs, + `moreterms.5.0.0`, `*.undeadnorms.zip`).
- Les index 5.2.1 sont produits par le Java d'origine (harnais `tools/golden`), avec des variantes : cfs/non-cfs, suppressions,
  doc values de chaque type, vecteurs de termes, champs stockés volumineux, plusieurs segments.
- Chaque étape est validée par comparaison avec le lecteur Java d'origine (dump de ce que lit la classe Java, rejoué en TS).

## Taille estimée du chemin de lecture (fermeture des dépendances, hors écriture)
≈ 415 fichiers / 97 000 lignes Java, dont ≈ 30 000 déjà portées (store, util). Reste ≈ 65 000 lignes, contre ≈ 135 000 pour tout
le cœur : lire d'abord économise environ la moitié. `util.packed` (8 700 lignes) est en grande partie du code généré
(BulkOperation*) : à générer par script plutôt qu'à porter à la main.

## Jalons
| # | Jalon | Contenu | Validation |
|---|-------|---------|------------|
| M0 | Prérequis `util` | `Version`, `util.packed` (lecteurs, `BlockPackedReader`, `DirectReader`, BulkOperation générées), `PagedBytes`, `util.fst` (lecture), `util.automaton` (`CompiledAutomaton`, `RunAutomaton`, `ByteRunAutomaton`), `AttributeSource` | goldens Java (comme `util-small`) |
| M1 | Métadonnées d'index | `CodecUtil`, registre des codecs (table statique à la place du SPI), `IndexFileNames`, `SegmentInfos` (segments_N, toutes versions 4.0→5.2), `SegmentInfo`, `SegmentCommitInfo`, `FieldInfo(s)`, `Lucene50` SegmentInfo/FieldInfos/Compound/LiveDocs | dump des segments, champs, fichiers, suppressions = Java, sur tous les zips |
| M2 | Documents stockés | package `document` (Document, Field, FieldType, StoredField, `DocumentStoredFieldVisitor`), `codecs.compressing` (LZ4, DEFLATE via `node:zlib`, `CompressingStoredFieldsReader`), `Lucene50StoredFieldsFormat` | `reader.document(i)` identique pour tous les docs |
| M3 | Termes et postings | `BlockTreeTermsReader` (+FST), `Lucene50PostingsReader` (ForUtil), `PerFieldPostingsFormat`, `IndexReader`/`LeafReader`/`CodecReader`/`SegmentReader`/`DirectoryReader`/`MultiReader`/`MultiFields`/`MultiTermsEnum`, `Terms`, `TermsEnum`, `PostingsEnum` (docs, freqs, positions, offsets, payloads) | énumération complète des termes + postings = Java |
| M4 | DocValues, normes, vecteurs | `Lucene50DocValuesFormat`, normes, `PerFieldDocValuesFormat`, `CompressingTermVectorsReader`, les 5 types de doc values | valeurs doc par doc = Java |
| M5 | Recherche | `IndexSearcher`, `Weight`/`Scorer`/`BulkScorer`, `TermQuery`, `BooleanQuery`, `PhraseQuery`, `MatchAllDocsQuery`, `TermRangeQuery`/`NumericRangeQuery`, `PrefixQuery`/`WildcardQuery`/`RegexpQuery`/`FuzzyQuery`, filtres, `Sort`/`TopDocs`/collecteurs, `DefaultSimilarity`/`BM25Similarity` | TopDocs (doc ids et scores, bit à bit sur les floats) = Java |
| M6 | Index 4.x | codecs `lucene40`, `41`, `42`, `45`, `46`, `49`, `410` (backward-codecs), `SegmentInfos` anciens formats | mêmes dumps que M1–M5 sur les zips 4.x |
| M7 | Texte libre | `analysis` (Analyzer, TokenStream, attributs) pour construire des requêtes à partir de texte ; éventuellement un QueryParser minimal (le vrai est dans un module hors cœur) | à décider |

## État
- M0 : fait pour ce que M1–M2 demandent (Version, util.packed, PagedBytes, util.fst en lecture). Restent, à la demande de M3/M5 :
  util.automaton, AttributeSource, autres Outputs, IntsRefFSTEnum/Util, PackedLongValues/GrowableWriter/PagedMutable.
- M1 : fait pour les index 5.x (zips 5.0.0→5.2.0 + index écrits par Java 5.2.1) : SegmentInfos, SegmentInfo, SegmentCommitInfo,
  FieldInfo(s), registre de codecs, Lucene50 SegmentInfo/FieldInfos/Compound/LiveDocs ; comparés au Java (dump + 762 cas de
  fichiers corrompus/tronqués). `Lucene50Codec` est partiel : postings, doc values, normes et vecteurs lèvent
  UnsupportedOperationException jusqu'à M3–M4.
- M2 : fait (lecture seule) : package `document`, `codecs.compressing` (LZ4, DEFLATE via `node:zlib`, lecteur + index de stored fields),
  `Lucene50StoredFieldsFormat` (BEST_SPEED / BEST_COMPRESSION). Comparé au Java sur 18 index (dump de tous les documents, sous-ensemble
  de champs, visiteur NO/STOP, merge instance, clone, ramBytesUsed) + 339 cas de fichiers .fdt/.fdx/.cfs corrompus/tronqués. Les index 4.x (segments_N 4.0→4.10) se lisent dès que les codecs M6 existent.
- M3a/b/d (termes et postings, niveau `FieldsProducer`) : fait. `Terms`/`TermsEnum`/`PostingsEnum`, `BlockTreeTermsReader` + `FieldReader` +
  `SegmentTermsEnum(Frame)` (blocs flottants, seekCeil/seekExact/termState), `Lucene50PostingsReader` (BlockDocsEnum, BlockPostingsEnum,
  EverythingEnum), `Lucene50SkipReader`, `ForUtil`, `PerFieldPostingsFormat`. Comparé au Java (2 index générés : 3 + 2 segments, tous les
  `IndexOptions`, payloads/offsets, blocs flottants, listes de sauts multi-niveaux, suppressions) : stats de champ, tous les termes, postings
  pour les 6 combinaisons de flags (+ `liveDocs`, réutilisation d'enum), `advance` mêlé à `nextDoc`, ~1 700 seeks, `TermState`, `ramBytesUsed`,
  + 180 cas de fichiers .tim/.tip/.doc/.pos/.pay/.cfs corrompus/tronqués. `Terms.intersect` (automates) reporté à M5.
- M3c (lecteurs d'index) : fait en lecture seule. `IndexReader`, `LeafReader`, `CompositeReader`, `BaseCompositeReader`, `CodecReader`,
  `SegmentReader` (+ `SegmentCoreReaders`, `SegmentDocValues(Producer)`), `DirectoryReader`/`StandardDirectoryReader` (open, openIfChanged,
  isCurrent, listCommits, `IndexCommit`), `MultiReader`, `MultiFields`/`MultiTerms`/`MultiTermsEnum`/`MultiPostingsEnum`/`MultiBits`/`BitsSlice`,
  contextes (`LeafReaderContext`, `CompositeReaderContext`), `ReaderSlice`/`ReaderUtil`. Comparé au Java (postings-cfs/nocfs, gen-empty) :
  toString, numDocs/maxDoc, feuilles, commits, stats par champ, vue fusionnée (termes, postings avec liveDocs `MultiBits` et enveloppe `BitsSlice`,
  seeks, advance) et `MultiReader`. Les index avec normes / doc values / vecteurs (tous les index 5.x générés par Java sauf postings-*)
  lèvent `UnsupportedOperationException` à l'ouverture tant que M4 n'est pas fait.
- M4a (normes) : fait. `Lucene50NormsFormat` + `Lucene50NormsProducer` (les 7 encodages : constant, byte array, table, delta, indirect,
  patched bitset, patched table ; instance de merge ; `ramBytesUsed`/`getChildResources`). Comparé au Java sur 2 index générés (5 segments,
  champs choisis pour couvrir chaque encodage, suppressions) : valeurs de toutes les normes, toString, RAM, enfants, merge instance
  + 89 cas de fichiers .nvd/.nvm/.cfs corrompus/tronqués.
- M4b (doc values) : fait. `Lucene50DocValuesFormat` + `Lucene50DocValuesProducer` (numeric const/delta/gcd/table, binary fixe/variable/préfixe-compressé
  avec index inverse, sorted/sortedset/sortednumeric mono- et multi-valués, `getDocsWithField`, instance de merge, `ramBytesUsed`), `PerFieldDocValuesFormat`
  (lecture), `DocValues`, `RandomAccessOrds`, `Singleton*DocValues`, `SortedDocValuesTermsEnum`/`SortedSetDocValuesTermsEnum` ; `Lucene50Codec.docValuesFormat()` branché.
  Comparé au Java : 2 index générés (23 champs couvrant chaque encodage, valeurs extrêmes, valeurs manquantes, dictionnaires > 1024 termes) + génération de base de
  tous les segments Lucene50 des fixtures (dump exhaustif : valeurs, ords, lookupTerm, TermsEnum seekCeil/seekExact/next, RAM par champ, arbre des ressources, merge instance)
  + 128 cas de fichiers .dvd/.dvm/.cfs corrompus/tronqués. Les générations de mises à jour (dvupdates) passent par `SegmentDocValuesProducer` : validées au niveau lecteur après M4c.
- M4c (vecteurs de termes) : fait. `CompressingTermVectorsReader` (chunks, flags positions/offsets/payloads, `TVFields`/`TVTerms`/`TVTermsEnum`/`TVPostingsEnum`,
  instance clone, `ramBytesUsed`), `CompressingTermVectorsFormat` (lecture), `Lucene50TermVectorsFormat` ; `Lucene50Codec.termVectorsFormat()` branché.
  Comparé au Java : 2 index générés (6 champs couvrant chaque combinaison de flags, 0..6 champs par doc, même champ deux fois, suppressions, segments multi-chunks)
  + tous les segments Lucene50 des fixtures (dump exhaustif de chaque document, probes d'états illégaux, seekCeil/seekExact, clone, RAM, arbre des ressources)
  + 139 cas de fichiers .tvd/.tvx/.cfs corrompus/tronqués.
- M4d (SegmentReader de bout en bout) : fait. Les 26 index de test (tous les index 5.x, dont les générations de doc values `dvupdates`/`gen-dvupdates`, suppressions,
  segments compound ou non) s'ouvrent avec `DirectoryReader`/`SegmentReader` et donnent les mêmes résultats que Java : stored fields, postings (avec liveDocs), normes,
  doc values (producer et API LeafReader), vecteurs, field infos, RAM, arbre des ressources (`segreader.json`) ; `reader.json` couvre désormais tous les index.
  (L'ordre des producers de `SegmentDocValuesProducer` vient d'un set d'identité Java : comparé sans ordre.)
- M6a/M6b (index 4.x, début) : fait. 54 index de test 4.0 → 4.10 (zips de backward-codecs : cfs/nocfs, optimized, dvupdates.4.8.0, moreterms.4.0.0) ajoutés aux fixtures.
  Portés : `Lucene40SegmentInfoFormat`, `Lucene46SegmentInfoFormat`, `Lucene40/42/46FieldInfosFormat`, `Lucene40CompoundFormat/Reader`, `Lucene40LiveDocsFormat` + `BitVector`,
  `UndeadNormsProducer`, `Lucene40StoredFieldsFormat/Reader`, `Lucene41StoredFieldsFormat/Reader/IndexReader` ; les 7 codecs `Lucene40`…`Lucene410` sont enregistrés
  (les formats pas encore portés — postings 40/41, normes, doc values, vecteurs — sont des placeholders qui lèvent `UnsupportedOperationException("… not ported yet")`).
  Comparé au Java : segments_N / .si / .fnm / compound / .del de tous les index 4.x (+ 2 862 cas de fichiers corrompus) et stored fields de tous les index 4.x (+ 851 cas corrompus).
- M6c (postings 4.x) : fait. Lucene40BlockTreeTermsReader (versions 0→4, sans Intersect) + FieldReader/SegmentTermsEnum(+Frame)/Stats, Lucene40PostingsFormat/Reader/SkipListReader, Lucene41PostingsFormat/Reader/ForUtil/SkipReader/IntBlockTermState. Validé sur 56 index 4.x (postings4x.json : termes, stats, postings avec tous les flags, advance, seeks, états) + 1 038 cas de fichiers .tim/.tip/.frq/.prx/.doc/.pos/.pay/.cfs corrompus. Corrections au passage : les lecteurs d'octets FST lèvent AIOOBE hors bornes (boucle infinie sinon) et ForUtil lit numBits signé.
- M6d (doc values, normes, vecteurs 4.x) : fait. Doc values 40/42/45/49/410 (256 segments 4.x = Java), normes 40/42/49 (54 index, 564 cas corrompus), vecteurs `Lucene40TermVectorsReader` (.tvx/.tvd/.tvf) et `Lucene42TermVectorsReader` (compressing + Lucene41StoredFieldsIndexReader, checksum optionnel selon la version). `vectors.json` couvre désormais tous les index (5.x + 4.x) et `vectors-corrupt.json` 1 076 cas (.tvd/.tvx/.tvf/.cfs/.cfe). Au passage : `BulkOperationFactory.of` lève AIOOBE pour un bitsPerValue invalide (comme Java).
- M6e (lecteur de bout en bout 4.x) : fait. `reader.json` et `segreader.json` couvrent les 80 index (26 en 5.x + 54 en 4.0 → 4.10, dont `dvupdates.4.8.0` et `moreterms.4.0.0`) : `DirectoryReader`/`SegmentReader` TS = Java pour stored fields, postings, normes, doc values (producer + API LeafReader, générations), vecteurs, field infos, RAM et arbre des ressources.
- M5a (cœur de recherche) : fait. `IndexSearcher` (mono-thread, sans QueryCache : null par défaut en 5.2.1), `Query`/`Weight`/`Scorer`/`BulkScorer`/`Collector`/`LeafCollector`/`SimpleCollector`, `TopDocs` (merge par score), `TopDocsCollector`/`TopScoreDocCollector` (+ paging), `TotalHitCountCollector`, `HitQueue`, `Explanation`, `CollectionStatistics`/`TermStatistics`, `TermContext`, `TwoPhaseIterator`, `ConstantScore*`, `RandomAccessWeight`, `TermQuery`/`TermScorer`/`MatchAllDocsQuery`, similarités `Similarity`/`TFIDFSimilarity`/`DefaultSimilarity`/`BM25Similarity` (chaque opération float arrondie par `Math.fround`). Validé sur les 80 index (`search.json`) avec Default et deux BM25 : total, maxScore et score de chaque hit en bits, `count`, `searchAfter`, `explain` (texte), collectors, `toString`.
- M5c (BooleanQuery) : fait. `BooleanQuery`/`BooleanClause` (MUST/FILTER/SHOULD/MUST_NOT, minShouldMatch, disableCoord, rewrite, toString/equals/hashCode), `BooleanWeight`, `BooleanScorer` (BulkScorer par fenêtres de 2048 docs), `MinShouldMatchSumScorer`, `DisjunctionSumScorer`/`DisjunctionScorer`/`DisiPriorityQueue`/`DisiWrapper`, `ConjunctionScorer`/`ConjunctionDISI`, `ReqExclScorer`, `ReqOptSumScorer`, `BooleanTopLevelScorers`, `FakeScorer`. Validé sur les 80 index (`search-bool.json`, mode `bool` de GoldenSearch) : 34 familles de requêtes × 3 similarités (hits/scores en bits, count, searchAfter, explain, itération directe nextDoc/advance avec et sans scores).
- M5d (PhraseQuery) : fait. `PhraseQuery` (rewrite, positions explicites, toString/equals/hashCode), `ExactPhraseScorer`, `SloppyPhraseScorer` (groupes de répétitions), `PhrasePositions`, `PhraseQueue`. Validé sur les 80 index (`search-phrase.json`, mode `phrase` de GoldenSearch) : phrases extraites des vrais documents (exactes, sloppy, inversées, trous, répétitions, même position, boostées, dans un BooleanQuery, champ sans positions) × 3 similarités, scores en bits, explain, itération directe.
- M5e (requêtes multi-termes + `util.automaton`) : fait. `util.automaton` complet pour la lecture (`Automaton`/`Automata`/`Operations`/`MinimizationOperations`/`RegExp`/`CompiledAutomaton`/`RunAutomaton`/`ByteRunAutomaton`/`LevenshteinAutomata` + tables Lev1/Lev1T/Lev2/Lev2T, `DaciukMihov`, `UTF32ToUTF8`), `AutomatonTermsEnum`/`FilteredTermsEnum`/`SingleTermsEnum`, `Terms.intersect` générique (l'`IntersectTermsEnum` de BlockTree, simple optimisation, n'est pas porté), `MultiTermQuery` + rewrites (`CONSTANT_SCORE_REWRITE`, `SCORING_BOOLEAN_REWRITE`, `CONSTANT_SCORE_BOOLEAN_REWRITE`, `TopTerms*`), `ConstantScoreQuery`, `AutomatonQuery`, `TermRangeQuery`, `PrefixQuery`, `WildcardQuery`, `RegexpQuery`, `FuzzyQuery`/`FuzzyTermsEnum`. Validé sur les 80 index (`search-multi.json`, mode `multi` de GoldenSearch) : ~60 requêtes par champ × 2 similarités (scores en bits, count, searchAfter, explain, scan direct) + dump `toDot()` d'automates issus de RegExp et de LevenshteinAutomata (numérotation des états identique).
- M5f (NumericRangeQuery) : fait. `NumericRangeQuery` (int/long/float/double, `precisionStep`, `NumericRangeTermsEnum` avec seek par sous-intervalle) sur `NumericUtils.splitRange`. Validé sur les 80 index (`search-numeric.json`, mode `numeric` de GoldenSearch) : champs numériques détectés dans les index (trieInt/trieLong, int/long/float), 12 familles de bornes × 3 précisions × 4 types × 2 similarités, rewrites SCORING/CONSTANT_SCORE_BOOLEAN/TopTerms.
- M5g (tri) : fait. `Sort`, `SortField` (LONG/INT/FLOAT/DOUBLE/STRING/STRING_VAL/SCORE/DOC/CUSTOM, `missingValue`, `STRING_FIRST/LAST`), `FieldComparator` (toutes variantes + `TermOrdValComparator`/`TermValComparator`), `FieldValueHitQueue`, `FieldDoc`, `TopFieldDocs`, `TopFieldCollector` (avec/sans scores/maxScore, `searchAfter` paginé), `ScoreCachingWrappingScorer`, `TopDocs.merge(sort, …)`, `IndexSearcher.search/searchAfter(…, sort, …)`. Validé sur les 80 index (`search-sort.json`, mode `sort` de GoldenSearch) : champs DocValues détectés par segment, 4 tris de base × tris par champ (asc/desc/missing/multi/score) × 3 requêtes × 2 similarités, pagination, collecteurs directs, exceptions comprises.
- M5h (MultiPhraseQuery) : fait. `MultiPhraseQuery` + `UnionPostingsEnum` (union de positions), scorers exact/sloppy partagés avec `PhraseQuery`. Validé sur les 80 index (`search-mphrase.json`, mode `mphrase`) : unions, termes absents, positions explicites, slop 0/1/2/5, boost, BooleanQuery, 3 similarités, scan/explain.
- M5i (spans) : fait. Paquet `search.spans` complet : `Spans`, `SpanQuery`/`SpanWeight`/`SpanScorer`, `TermSpans`/`SpanTermQuery`, `SpanNearQuery` (+ `NearSpansOrdered`/`Unordered`/`PayloadOrdered`), `SpanOrQuery`, `SpanNotQuery`, `SpanFirstQuery`/`SpanPositionRangeQuery`/`SpanPositionCheckQuery`, `SpanContaining`/`SpanWithin`, `FieldMaskingSpanQuery`, `SpanMultiTermQueryWrapper` (+ rewrites), `SpanPayloadCheckQuery`/`SpanNearPayloadCheckQuery`, `FilterSpans`/`ConjunctionSpans`/`ContainSpans`; `TwoPhaseIterator` gère les `Spans`. Validé sur les 80 index (`search-spans.json.gz`, mode `spans`, ~100 requêtes par champ, 2 similarités, scan/explain/searchAfter).
- M5j (DisjunctionMax) : fait. `DisjunctionMaxQuery`/`DisjunctionMaxScorer`, `MatchNoDocsQuery`. Validé sur les 80 index (`search-dismax.json.gz`, mode `dismax`), explain compris. Correction au passage : `Float.toString` (égalités décimales exactes → chiffre pair comme Java).
- M5k (tris multivalués) : fait. `SortedNumericSelector`/`SortedNumericSortField`, `SortedSetSelector`/`SortedSetSortField` (MIN/MAX/MIDDLE_MIN/MIDDLE_MAX). Validé sur les 80 index (`search-sortmv.json.gz`, mode `sortmv`).
- M5l (requêtes DocValues) : fait. `FieldValueQuery`, `DocValuesRangeQuery` (long/BytesRef), `DocValuesTermsQuery`, `DocValuesRewriteMethod` (+ `DocValuesDocIdSet`, `FilteredDocIdSet(Iterator)`, `BitsFilteredDocIdSet`). Validé sur les 80 index (`search-dvq.json.gz`, mode `dvq`) : plages numériques/octets, bornes ouvertes/exclusives/extrêmes, termes absents/dupliqués/vides, boosts, réécriture MultiTermQuery via DocValues, types invalides (exceptions comprises).
- M5m (filtres) : fait. `Filter`, `QueryWrapperFilter`, `FilteredQuery` (+ `FilterStrategy` : random-access, leap-frog filter/query first, query first), `MultiTermQueryWrapperFilter`, `TermRangeFilter`, `PrefixFilter`, `NumericRangeFilter`, `FieldValueFilter`, `DocValuesRangeFilter` (string/bytes/int/long/float/double), `DocValuesTermsFilter`, `DocTermOrdsRangeFilter`. Validé sur les 80 index (`search-filter.json.gz`, mode `filter`) : filtres seuls, combinés à 3 requêtes × 4 stratégies, boost, equals, explain, exceptions de type DocValues.
- M5n (collecteurs, rescorers) : fait. `MultiCollector`, `PositiveScoresOnlyCollector`, `CachingCollector` (create / createDocs), `TimeLimitingCollector` (+ `TimerThread` via timer JS), `Rescorer`/`QueryRescorer`/`SortRescorer`, `NGramPhraseQuery`, `SimpleFieldComparator`, `DocTermOrdsRewriteMethod`. Validé sur les 80 index (`search-coll.json.gz`, mode `coll`) : collecteurs combinés, replay du cache (avec/sans scores, dépassement), délais simulés par compteur, rescoring avec explain, réécriture n-gram.
- Suite : caches de requêtes/filtres (`LRUQueryCache`, `CachingWrapperFilter`…), `SearcherManager`/`ReferenceManager`, puis analyse (M7) : `Analyzer`/`TokenStream`/`StandardAnalyzer`, mini QueryParser. Les payloads (`PayloadTermQuery`…) vivent dans le module `queries`, hors du noyau 5.2.1.

## Hors périmètre pour l'instant
Écriture d'index (IndexWriter, DocumentsWriter, merges, codecs en écriture), NRT, snapshots, `CheckIndex`, `IndexUpgrader`,
Lucene 3.x (non lisible par 5.2.1), modules (facet, grouping, highlighter, queryparser…).
