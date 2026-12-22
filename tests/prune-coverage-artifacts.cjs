const COVERAGE_NAMES = ['backend-coverage', 'web-coverage'];

function selectArtifacts(artifacts) {
  const live = artifacts.filter((artifact) => artifact.expired === false);
  const ordered = [...live].sort((a, b) =>
    Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id,
  );
  const keep = ordered.find((artifact) => artifact.size_in_bytes > 0);
  if (!keep) return { keep: undefined, remove: [] };
  // Never remove uploads newer than the last complete, nonempty report.
  return { keep, remove: ordered.slice(ordered.indexOf(keep) + 1) };
}

async function pruneCoverageArtifacts({ github, repo, dryRun = false }) {
  const results = [];
  for (const name of COVERAGE_NAMES) {
    const artifacts = await github.paginate(
      github.rest.actions.listArtifactsForRepo,
      { ...repo, name, per_page: 100 },
    );
    const { keep, remove } = selectArtifacts(artifacts.filter((a) => a.name === name));
    if (!keep) continue;
    // Recheck the replacement before deleting anything: listing may be stale.
    const { data: replacement } = await github.rest.actions.getArtifact({
      ...repo, artifact_id: keep.id,
    });
    if (replacement.expired || replacement.size_in_bytes <= 0) continue;
    let deleted = 0;
    let bytes = 0;
    for (const artifact of remove) {
      if (!dryRun) {
        try {
          await github.rest.actions.deleteArtifact({ ...repo, artifact_id: artifact.id });
        } catch (error) {
          if (error.status === 404) continue; // Already removed by another cleanup.
          throw error;
        }
      }
      deleted += 1;
      bytes += artifact.size_in_bytes;
    }
    results.push({ name, keptId: keep.id, deleted, bytes, dryRun });
  }
  return results;
}

module.exports = { selectArtifacts, pruneCoverageArtifacts };
