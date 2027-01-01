#!/usr/bin/env bash
# Regenerates test/golden/util.json, util-small.json, util-refs.json, util-sorters.json, store-data.json, store-io.json, store-dir.json, store-more.json store-fs.json, indexmeta.json, codecutil.json, fst.json, pagedbytes.json, blockpacked.json, version.json, segments.json, segments-corrupt.json, storedfields.json and storedfields-corrupt.json from the ORIGINAL Lucene 5.2.1 Java classes.
#
# Usage: tools/golden/generate.sh [path/to/lucene-5.2.1] [scratch dir]
#
# Needs a JDK (javac + java). Only the few util classes the harness touches are
# compiled (javac pulls their dependencies from the Lucene source tree).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
LUCENE="${1:-$ROOT/../lucene-src/lucene-5.2.1}"
SCRATCH="${2:-$(mktemp -d)}"
SRC="$LUCENE/core/src/java"
UTIL="$SRC/org/apache/lucene/util"
STORE="$SRC/org/apache/lucene/store"
SEARCH="$SRC/org/apache/lucene/search"

mkdir -p "$SCRATCH/classes"
javac --release 8 -nowarn -d "$SCRATCH/classes" -sourcepath "$SRC" \
  "$UTIL/BitUtil.java" "$UTIL/MathUtil.java" "$UTIL/UnicodeUtil.java" \
  "$UTIL/StringHelper.java" "$UTIL/BytesRef.java" "$HERE/Golden.java" \
  "$UTIL/ArrayUtil.java" "$UTIL/IntsRef.java" "$UTIL/LongsRef.java" "$UTIL/CharsRef.java" \
  "$UTIL/BytesRefBuilder.java" "$UTIL/CharsRefBuilder.java" "$UTIL/IntsRefBuilder.java" "$HERE/GoldenRefs.java" \
  "$UTIL/Sorter.java" "$UTIL/IntroSorter.java" "$UTIL/InPlaceMergeSorter.java" "$UTIL/TimSorter.java" \
  "$UTIL/CollectionUtil.java" "$HERE/org/apache/lucene/util/GoldenSorters.java" \
  "$STORE/DataInput.java" "$STORE/DataOutput.java" "$STORE/ByteArrayDataInput.java" "$STORE/ByteArrayDataOutput.java" \
  "$STORE/InputStreamDataInput.java" "$STORE/OutputStreamDataOutput.java" "$HERE/GoldenStore.java" \
  "$STORE/BufferedIndexInput.java" "$STORE/BufferedChecksumIndexInput.java" "$STORE/BufferedChecksum.java" \
  "$STORE/IOContext.java" "$STORE/FlushInfo.java" "$STORE/MergeInfo.java" "$STORE/IndexOutput.java" "$HERE/GoldenStoreIO.java" \
  "$STORE/RAMDirectory.java" "$STORE/RAMFile.java" "$STORE/RAMInputStream.java" "$STORE/RAMOutputStream.java" \
  "$STORE/Lock.java" "$STORE/NoLockFactory.java" "$STORE/SingleInstanceLockFactory.java" "$STORE/FilterDirectory.java" \
  "$STORE/TrackingDirectoryWrapper.java" "$UTIL/IOUtils.java" "$UTIL/Accountables.java" "$STORE/OutputStreamIndexOutput.java" "$STORE/RateLimiter.java" "$STORE/RateLimitedIndexOutput.java" \
  "$STORE/FileSwitchDirectory.java" "$STORE/NRTCachingDirectory.java" "$HERE/GoldenStoreDir.java" "$HERE/GoldenStoreMore.java" \
  "$STORE/FSDirectory.java" "$STORE/SimpleFSDirectory.java" "$STORE/NIOFSDirectory.java" "$STORE/MMapDirectory.java" \
  "$STORE/ByteBufferIndexInput.java" "$STORE/SimpleFSLockFactory.java" "$STORE/NativeFSLockFactory.java" \
  "$STORE/VerifyingLockFactory.java" "$HERE/org/apache/lucene/store/GoldenStoreFS.java" \
  "$UTIL/SloppyMath.java" "$UTIL/NumericUtils.java" "$UTIL/SmallFloat.java" "$UTIL/PriorityQueue.java" "$UTIL/SentinelIntSet.java" \
  "$UTIL/MergedIterator.java" "$UTIL/SetOnce.java" "$UTIL/Counter.java" "$UTIL/RefCount.java" "$UTIL/ToStringUtils.java" \
  "$UTIL/RamUsageEstimator.java" "$HERE/org/apache/lucene/util/GoldenUtilSmall.java" \
  "$UTIL/FixedBitSet.java" "$UTIL/LongBitSet.java" "$UTIL/SparseFixedBitSet.java" "$UTIL/BitSet.java" "$UTIL/BitSetIterator.java" \
  "$UTIL/BitDocIdSet.java" "$SEARCH/DocIdSet.java" "$SEARCH/DocIdSetIterator.java" "$HERE/org/apache/lucene/util/GoldenBitSets.java" \
  "$HERE/org/apache/lucene/util/packed/GoldenPacked.java" "$HERE/org/apache/lucene/util/packed/GoldenBlockPacked.java" "$HERE/org/apache/lucene/util/GoldenVersion.java" "$HERE/org/apache/lucene/util/GoldenPagedBytes.java" "$HERE/org/apache/lucene/util/fst/GoldenFST.java" "$HERE/org/apache/lucene/index/GoldenIndexMeta.java" "$HERE/org/apache/lucene/codecs/GoldenCodecUtil.java"

# tests.seed makes StringHelper.randomId() and BytesRef.hashCode() reproducible
java -Dtests.seed=DEADBEEF -cp "$SCRATCH/classes" Golden > "$ROOT/test/golden/util.json"
echo "wrote $ROOT/test/golden/util.json"

# RamUsageEstimator (hence ArrayUtil.MAX_ARRAY_LENGTH and the growth sizes) depends on the JVM
# object layout; the TypeScript port models a 64-bit JVM with compressed oops, so pin it.
java -XX:+UseCompressedOops -cp "$SCRATCH/classes" GoldenRefs > "$ROOT/test/golden/util-refs.json"
echo "wrote $ROOT/test/golden/util-refs.json"

# GoldenSorters lives in package org.apache.lucene.util to reach package-private members of Sorter.
# Run with Lucene's assertions enabled (-ea, as in Lucene's own test suite): TimSorter.mergeLo/mergeHi
# call compare() inside an assert, and the TypeScript port evaluates its assertions by default
# (LUCENE_ASSERTIONS=0 turns them off), so the recorded call counts include those compare() calls.
java -ea:org.apache.lucene.util... -cp "$SCRATCH/classes" org.apache.lucene.util.GoldenSorters > "$ROOT/test/golden/util-sorters.json"
echo "wrote $ROOT/test/golden/util-sorters.json"

# Data IO classes of the store package (no assertions: ByteArrayDataOutput's assert is covered by a unit test).
java -cp "$SCRATCH/classes" GoldenStore > "$ROOT/test/golden/store-data.json"
echo "wrote $ROOT/test/golden/store-data.json"

java -cp "$SCRATCH/classes" GoldenStoreIO > "$ROOT/test/golden/store-io.json"
echo "wrote $ROOT/test/golden/store-io.json"

# Directory family: RAMDirectory, locks, copyFrom, IOUtils, Accountables. LOCK_POLL_INTERVAL is set to 1 ms in main().
java -cp "$SCRATCH/classes" GoldenStoreDir > "$ROOT/test/golden/store-dir.json"
echo "wrote $ROOT/test/golden/store-dir.json"

# OutputStreamIndexOutput, RateLimiter, RateLimitedIndexOutput, FileSwitchDirectory, NRTCachingDirectory, Double.toString.
java -cp "$SCRATCH/classes" GoldenStoreMore > "$ROOT/test/golden/store-more.json"
echo "wrote $ROOT/test/golden/store-more.json"

# File-system directories, file locks, ByteBufferIndexInput, VerifyingLockFactory, IOUtils.fsync/rm, java.nio.ByteBuffer.
# Works in a temporary directory (replaced by "<D>" in the recorded strings); assertions on, like Lucene's tests.
FSDIR="$(mktemp -d)"
java -ea:org.apache.lucene... -cp "$SCRATCH/classes" org.apache.lucene.store.GoldenStoreFS "$FSDIR" > "$ROOT/test/golden/store-fs.json"
rm -rf "$FSDIR"
echo "wrote $ROOT/test/golden/store-fs.json"

# Small util classes (SloppyMath, NumericUtils, SmallFloat, PriorityQueue, SentinelIntSet, MergedIterator, SetOnce, Counter,
# RefCount, ToStringUtils, RamUsageEstimator.sizeOf, Float.toString): assertions on, compressed oops pinned.
java -XX:+UseCompressedOops -ea:org.apache.lucene.util... -cp "$SCRATCH/classes" org.apache.lucene.util.GoldenUtilSmall > "$ROOT/test/golden/util-small.json"
echo "wrote $ROOT/test/golden/util-small.json"

# Bit sets (FixedBitSet, LongBitSet, SparseFixedBitSet, BitSetIterator, BitDocIdSet, DocIdSet, DocIdSetIterator), assertions on.
java -XX:+UseCompressedOops -ea:org.apache.lucene... -cp "$SCRATCH/classes" org.apache.lucene.util.GoldenBitSets > "$ROOT/test/golden/bitsets.json"
echo "wrote $ROOT/test/golden/bitsets.json"

# util.packed (BulkOperation*, PackedInts and its readers/writers/mutables, PackedDataInput/Output), assertions on.
java -XX:+UseCompressedOops -ea:org.apache.lucene... -cp "$SCRATCH/classes" org.apache.lucene.util.packed.GoldenPacked > "$ROOT/test/golden/packed.json"
echo "wrote $ROOT/test/golden/packed.json"

# BlockPacked*/MonotonicBlockPacked*/DirectReader/DirectWriter, assertions on.
java -XX:+UseCompressedOops -ea:org.apache.lucene... -cp "$SCRATCH/classes" org.apache.lucene.util.packed.GoldenBlockPacked > "$ROOT/test/golden/blockpacked.json"
echo "wrote $ROOT/test/golden/blockpacked.json"

# util.Version
java -ea:org.apache.lucene... -cp "$SCRATCH/classes" org.apache.lucene.util.GoldenVersion > "$ROOT/test/golden/version.json"
echo "wrote $ROOT/test/golden/version.json"

# util.PagedBytes
java -XX:+UseCompressedOops -ea:org.apache.lucene... -cp "$SCRATCH/classes" org.apache.lucene.util.GoldenPagedBytes > "$ROOT/test/golden/pagedbytes.json"
echo "wrote $ROOT/test/golden/pagedbytes.json"

# util.fst (BytesStore, FST read path, BytesRefFSTEnum); FSTs are built by the original Builder
java -XX:+UseCompressedOops -ea:org.apache.lucene... -cp "$SCRATCH/classes" org.apache.lucene.util.fst.GoldenFST > "$ROOT/test/golden/fst.json"
echo "wrote $ROOT/test/golden/fst.json"

# index.IndexFileNames / FieldInfo / FieldInfos
java -ea:org.apache.lucene... -cp "$SCRATCH/classes" org.apache.lucene.index.GoldenIndexMeta > "$ROOT/test/golden/indexmeta.json"
echo "wrote $ROOT/test/golden/indexmeta.json"

# CodecUtil (headers, index headers, footers, checksums) and the index format exceptions, assertions on.
java -ea:org.apache.lucene... -cp "$SCRATCH/classes" org.apache.lucene.codecs.GoldenCodecUtil > "$ROOT/test/golden/codecutil.json"
echo "wrote $ROOT/test/golden/codecutil.json"

# index.SegmentInfos & the Lucene50 metadata formats: indexes written by the original IndexWriter (gen), then what the
# original readers see in them (dump) and how they fail on damaged files (corrupt). Needs the whole core compiled
# (attribute classes are loaded by reflection) plus the few analysis-common packages StandardAnalyzer uses, and the SPI
# files of core. Uses NIOFSDirectory (MMapDirectory's unmap hack does not work on recent JDKs).
CORE="$LUCENE/core/src"
ACOMMON="$LUCENE/analysis/common/src/java/org/apache/lucene/analysis"
mkdir -p "$SCRATCH/full"
find "$CORE/java" "$ACOMMON/standard" "$ACOMMON/util" "$ACOMMON/core" "$ACOMMON/miscellaneous" -name '*.java' > "$SCRATCH/full/files.txt"
javac --release 8 -nowarn -d "$SCRATCH/full" -sourcepath "$CORE/java:$LUCENE/analysis/common/src/java" @"$SCRATCH/full/files.txt" "$HERE/org/apache/lucene/index/GoldenSegments.java" "$HERE/org/apache/lucene/index/GoldenStoredFields.java"
# backward-codecs (Lucene 4.x read-only codecs) + their SPI registrations: needed to read the 4.x fixture indexes
mkdir -p "$SCRATCH/bc"
find "$LUCENE/backward-codecs/src/java" -name '*.java' > "$SCRATCH/bc/files.txt"
javac --release 8 -nowarn -d "$SCRATCH/bc" -cp "$SCRATCH/full" -sourcepath "$LUCENE/backward-codecs/src/java:$CORE/java" @"$SCRATCH/bc/files.txt"
CP="$SCRATCH/full:$SCRATCH/bc:$CORE/resources:$LUCENE/backward-codecs/src/resources"
IDX="$ROOT/test/fixtures/indexes"
# (the index.4.* / index.5.* / dvupdates.* / moreterms.* directories are unzipped from backward-codecs/src/test/org/apache/lucene/index/*.zip,
#  files directly in the directory, write.lock removed)
rm -rf "$IDX"/gen-*
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSegments gen "$IDX"
find "$IDX" -name write.lock -delete
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSegments dump "$IDX"/* > "$ROOT/test/golden/segments.json"
echo "wrote $ROOT/test/golden/segments.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSegments corrupt "$IDX"/gen-cfs "$IDX"/gen-nocfs-deletes "$IDX"/gen-dvupdates "$IDX"/gen-empty "$IDX"/index.5.0.0-cfs "$IDX"/index.5.1.0-nocfs > "$ROOT/test/golden/segments-corrupt.json"
echo "wrote $ROOT/test/golden/segments-corrupt.json"

# stored fields (CompressingStoredFieldsReader, LZ4/DEFLATE, document package): two more indexes written with BEST_SPEED /
# BEST_COMPRESSION (big values, every stored type), what the original reader returns for every document in every index
# (dump) and how it fails on damaged .fdt/.fdx/.cfs files (corrupt).
rm -rf "$IDX"/stored-*
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSegments genstored "$IDX"
find "$IDX" -name write.lock -delete
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenStoredFields dump "$IDX"/* > "$ROOT/test/golden/storedfields.json"
echo "wrote $ROOT/test/golden/storedfields.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenStoredFields corrupt "$IDX"/stored-fast "$IDX"/stored-high "$IDX"/index.5.2.0-cfs "$IDX"/index.5.0.0-nocfs "$IDX"/index.4.0.0-cfs "$IDX"/index.4.0.0-nocfs "$IDX"/index.4.1.0-cfs "$IDX"/index.4.2.0-nocfs "$IDX"/index.4.10.0-cfs > "$ROOT/test/golden/storedfields-corrupt.json"
echo "wrote $ROOT/test/golden/storedfields-corrupt.json"

# postings (BlockTree terms + Lucene50 postings + PerField): two generated indexes (cfs / non-cfs, several segments,
# every IndexOptions, payloads, floor blocks, skip lists, deletes) and what the original FieldsProducer returns for them.
rm -rf "$IDX"/postings-*
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenPostings gen "$IDX"
find "$IDX" -name write.lock -delete
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenPostings dump "$IDX"/postings-cfs "$IDX"/postings-nocfs > "$ROOT/test/golden/postings.json"
echo "wrote $ROOT/test/golden/postings.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenPostings corrupt "$IDX"/postings-cfs "$IDX"/postings-nocfs > "$ROOT/test/golden/postings-corrupt.json"
echo "wrote $ROOT/test/golden/postings-corrupt.json"
# postings of the Lucene 4.x indexes (Lucene40BlockTreeTermsReader + Lucene40/41PostingsReader); needs the backward-codecs
# classes in CP and the GoldenBT helper (package-private block tree readers).
javac --release 8 -nowarn -d "$SCRATCH/full" -cp "$SCRATCH/full:$SCRATCH/bc" -sourcepath "$CORE/java" "$HERE/org/apache/lucene/codecs/blocktree/GoldenBT.java" "$HERE/org/apache/lucene/index/GoldenPostings.java"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenPostings dump "$IDX"/index.4.* "$IDX"/dvupdates.4.8.0 "$IDX"/moreterms.4.0.0 > "$ROOT/test/golden/postings4x.json"
echo "wrote $ROOT/test/golden/postings4x.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenPostings corrupt "$IDX"/index.4.0.0-nocfs "$IDX"/index.4.0.0-cfs "$IDX"/index.4.1.0-nocfs "$IDX"/index.4.6.0-nocfs "$IDX"/index.4.8.0-nocfs "$IDX"/index.4.10.4-nocfs "$IDX"/index.4.10.4-cfs "$IDX"/moreterms.4.0.0 > "$ROOT/test/golden/postings4x-corrupt.json"
echo "wrote $ROOT/test/golden/postings4x-corrupt.json"

# index readers (DirectoryReader / SegmentReader / MultiReader / MultiFields...): only indexes without norms, doc values
# or term vectors can be read by the TypeScript port until M4.
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenReader dump "$IDX"/* > "$ROOT/test/golden/reader.json"
echo "wrote $ROOT/test/golden/reader.json"

# norms (Lucene50NormsProducer): two generated indexes whose fields hit every norms encoding (constant, byte array, table, delta,
# indirect, patched bitset, patched table), + damaged .nvd/.nvm/.cfs files.
rm -rf "$IDX"/norms-*
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenNorms gen "$IDX"
find "$IDX" -name write.lock -delete
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenNorms dump "$IDX"/norms-cfs "$IDX"/norms-nocfs > "$ROOT/test/golden/norms.json"
echo "wrote $ROOT/test/golden/norms.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenNorms corrupt "$IDX"/norms-cfs "$IDX"/norms-nocfs > "$ROOT/test/golden/norms-corrupt.json"
echo "wrote $ROOT/test/golden/norms-corrupt.json"

# norms of the Lucene 4.x fixtures (Lucene40NormsReader / Lucene42NormsProducer / Lucene49NormsProducer) + damaged files of a sample.
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenNorms dump "$IDX"/index.4.* "$IDX"/dvupdates.4.8.0 "$IDX"/moreterms.4.0.0 > "$ROOT/test/golden/norms4x.json"
echo "wrote $ROOT/test/golden/norms4x.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenNorms corrupt "$IDX"/index.4.0.0-cfs "$IDX"/index.4.0.0-nocfs "$IDX"/index.4.1.0-nocfs "$IDX"/index.4.2.0-nocfs "$IDX"/index.4.6.1-nocfs "$IDX"/index.4.9.0-nocfs "$IDX"/index.4.10.0-nocfs "$IDX"/index.4.10.0-cfs > "$ROOT/test/golden/norms4x-corrupt.json"
echo "wrote $ROOT/test/golden/norms4x-corrupt.json"

# doc values (Lucene50DocValuesProducer, PerFieldDocValuesFormat, DocValues, TermsEnums over the dictionaries): two generated
# indexes covering every numeric / binary / sorted / sortedset / sortednumeric encoding, + core generation of every fixture, + damaged
# .dvd/.dvm/.cfs files.
rm -rf "$IDX"/dv-*
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenDocValues gen "$IDX"
find "$IDX" -name write.lock -delete
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenDocValues dump "$IDX"/* > "$ROOT/test/golden/docvalues.json"
echo "wrote $ROOT/test/golden/docvalues.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenDocValues corrupt "$IDX"/dv-cfs "$IDX"/dv-nocfs "$IDX"/index.5.2.0-cfs > "$ROOT/test/golden/docvalues-corrupt.json"
echo "wrote $ROOT/test/golden/docvalues-corrupt.json"

# doc values of the Lucene 4.x fixtures (Lucene40DocValuesReader / Lucene42 / Lucene45 / Lucene49 / Lucene410 producers); dv.all makes the
# harness read every segment, whatever its codec.
java -ea:org.apache.lucene... -Ddv.all=true -cp "$CP" org.apache.lucene.index.GoldenDocValues dump "$IDX"/index.4.* "$IDX"/dvupdates.4.8.0 "$IDX"/moreterms.4.0.0 > "$ROOT/test/golden/docvalues4x.json"
echo "wrote $ROOT/test/golden/docvalues4x.json"

# term vectors (CompressingTermVectorsReader / Lucene50TermVectorsFormat): two generated indexes covering terms-only / positions /
# offsets / positions+offsets / payloads, multi-field docs, multi-chunk segments, + every Lucene50 fixture + damaged .tvd/.tvx/.cfs files.
rm -rf "$IDX"/tv-*
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenVectors gen "$IDX"
find "$IDX" -name write.lock -delete
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenVectors dump "$IDX"/* > "$ROOT/test/golden/vectors.json"
echo "wrote $ROOT/test/golden/vectors.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenVectors corrupt "$IDX"/tv-cfs "$IDX"/tv-nocfs "$IDX"/index.5.2.0-cfs "$IDX"/index.4.0.0-cfs "$IDX"/index.4.0.0-nocfs "$IDX"/index.4.1.0-nocfs "$IDX"/index.4.2.0-cfs "$IDX"/index.4.2.0-nocfs "$IDX"/index.4.6.0-nocfs "$IDX"/index.4.10.4-cfs "$IDX"/index.4.10.4-nocfs > "$ROOT/test/golden/vectors-corrupt.json"
echo "wrote $ROOT/test/golden/vectors-corrupt.json"

# end-to-end SegmentReader on every fixture (stored fields, postings + live docs, norms, doc values incl. generations, vectors).
# NB: must run after every fixture generator above.
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSegReader dump "$IDX"/* > "$ROOT/test/golden/segreader.json"
echo "wrote $ROOT/test/golden/segreader.json"

# search layer (IndexSearcher / TermQuery / MatchAllDocsQuery / TopScoreDocCollector / DefaultSimilarity / BM25Similarity): scores as float bits,
# explain, searchAfter, count on every fixture index. NB: must run after every fixture generator above.
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch dump "$IDX"/* > "$ROOT/test/golden/search.json"
echo "wrote $ROOT/test/golden/search.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch bool "$IDX"/* > "$ROOT/test/golden/search-bool.json"
echo "wrote $ROOT/test/golden/search-bool.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch phrase "$IDX"/* > "$ROOT/test/golden/search-phrase.json"
echo "wrote $ROOT/test/golden/search-phrase.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch multi "$IDX"/* > "$ROOT/test/golden/search-multi.json"
echo "wrote $ROOT/test/golden/search-multi.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch numeric "$IDX"/* > "$ROOT/test/golden/search-numeric.json"
echo "wrote $ROOT/test/golden/search-numeric.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch sort "$IDX"/* > "$ROOT/test/golden/search-sort.json"
echo "wrote $ROOT/test/golden/search-sort.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch mphrase "$IDX"/* > "$ROOT/test/golden/search-mphrase.json"
echo "wrote $ROOT/test/golden/search-mphrase.json"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch spans "$IDX"/* | gzip -9 > "$ROOT/test/golden/search-spans.json.gz"
echo "wrote $ROOT/test/golden/search-spans.json.gz"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch dismax "$IDX"/* | gzip -9 > "$ROOT/test/golden/search-dismax.json.gz"
echo "wrote $ROOT/test/golden/search-dismax.json.gz"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch sortmv "$IDX"/* | gzip -9 > "$ROOT/test/golden/search-sortmv.json.gz"
echo "wrote $ROOT/test/golden/search-sortmv.json.gz"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch dvq "$IDX"/* | gzip -9 > "$ROOT/test/golden/search-dvq.json.gz"
echo "wrote $ROOT/test/golden/search-dvq.json.gz"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch filter "$IDX"/* | gzip -9 > "$ROOT/test/golden/search-filter.json.gz"
echo "wrote $ROOT/test/golden/search-filter.json.gz"
java -ea:org.apache.lucene... -cp "$CP" org.apache.lucene.index.GoldenSearch coll "$IDX"/* | gzip -9 > "$ROOT/test/golden/search-coll.json.gz"
echo "wrote $ROOT/test/golden/search-coll.json.gz"

# analysis layer (StandardAnalyzer / StopAnalyzer / SimpleAnalyzer / WhitespaceAnalyzer / KeywordAnalyzer token dumps; CharArraySet/Map): needs analysis-common on the classpath
java -ea:org.apache.lucene... -cp "$CP:${LUCENE_SRC:-/home/claude/lucene-src/lucene-5.2.1}/analysis/common/src/resources" org.apache.lucene.analysis.GoldenAnalysis "$ROOT/test/fixtures/analysis-texts.b64" | gzip -9 > "$ROOT/test/golden/analysis.json.gz"
echo "wrote $ROOT/test/golden/analysis.json.gz"
java -ea:org.apache.lucene... -cp "$CP:${LUCENE_SRC:-/home/claude/lucene-src/lucene-5.2.1}/analysis/common/src/resources" org.apache.lucene.queryparser.GoldenQP "$ROOT/test/fixtures/queryparser-queries.txt" | gzip -9 > "$ROOT/test/golden/queryparser.json.gz"
echo "wrote $ROOT/test/golden/queryparser.json.gz"
java -ea:org.apache.lucene... -cp "$CP:${LUCENE_SRC:-/home/claude/lucene-src/lucene-5.2.1}/analysis/common/src/resources" org.apache.lucene.index.GoldenSearch qp "$IDX"/* | gzip -9 > "$ROOT/test/golden/search-qp.json.gz"
echo "wrote $ROOT/test/golden/search-qp.json.gz"
