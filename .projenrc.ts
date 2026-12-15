// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import * as fs from 'fs';
import { CdklabsConstructLibrary } from 'cdklabs-projen-project-types';
import { JsonPatch, javascript } from 'projen';
import { NodePackageManager, UpgradeDependenciesSchedule } from 'projen/lib/javascript';

// What the weekly upgrade does beyond projen's own: `upgradeCdk` moves cdkVersion (aws-cdk-lib, the
// devDependency and the peerDependency's floor) to the newest release; `fixAdvisories` re-resolves
// every package and resolves advisories no range allows a fix for. The upgrade PR's build tests both.
const UPGRADE_MAIN = { upgradeCdk: true, fixAdvisories: true };
const CDK_VERSION_FILE = 'build/cdk-version.json';

const project = new CdklabsConstructLibrary ({
  author: 'AWS',
  authorAddress: 'aws-cdk-dev@amazon.com',
  homepage: 'https://github.com/cdklabs/cdk-multi-az-observability',
  repositoryUrl: 'https://github.com/cdklabs/cdk-multi-az-observability/',
  // Moved by the weekly upgrade (UPGRADE_MAIN.upgradeCdk, projenrc/cdk_version.py).
  cdkVersion: JSON.parse(fs.readFileSync(CDK_VERSION_FILE, 'utf-8'))['aws-cdk-lib'],
  constructsVersion: '10.5.1',
  defaultReleaseBranch: 'main',
  jsiiVersion: '5.9.32',
  rosettaOptions: {
    strict: false
  },
  packageManager: NodePackageManager.YARN_BERRY,
  yarnBerryOptions: {
    version: '4.14.1',
    yarnRcOptions: {
      nodeLinker: javascript.YarnNodeLinker.NODE_MODULES,
    },
  },

  name: '@cdklabs/multi-az-observability',
  devDeps: [
    'cdklabs-projen-project-types@^0.3.16',
    'aws-cdk-lib',
    'cdk-nag',
    'jest@^30.3.0',
    '@types/jest@^30.0.0',
    'ts-jest@^29.4.6',
  ],
  private: false,
  npmAccess: javascript.NpmAccess.PUBLIC,
  license: 'Apache-2.0',
  githubOptions: {
    mergify: true,
    mergeQueue: true,
  },
  autoMerge: true,
  autoApproveUpgrades: true,
  autoApproveOptions: {
    allowedUsernames: ['cdklabs-automation', "github-bot", "dependabot[bot]"]
  },
  eslint: false,
  eslintOptions: {
    dirs: [
      '**/*.ts',
      '**/*.tsx',
    ],
    fileExtensions: [],
  },
  prettier: true,
  prerelease: 'alpha',
  projenrcTs: true,
  description:
    'A CDK construct for implementing multi-AZ observability to detect single AZ impairments',
  buildWorkflow: true,
  release: true,
  npmProvenance: false,
  releaseToNpm: true,
  majorVersion: 0,

  // Gets configured in the base task already and this conflicts
  // depsUpgrade: true,
  depsUpgradeOptions: {
    workflowOptions: {
      labels: ['auto-approve', 'auto-merge'],
      schedule: UpgradeDependenciesSchedule.WEEKLY,
    },
  },
  workflowRunsOn: [
    //'codebuild-Arm64CdkLabsGithubRunner-${{ github.run_id }}-${{ github.run_attempt }}',
    //"ubuntu-24.04-arm"
    "ubuntu-22.04-arm"
  ],
  // projen >=0.100 no longer applies `workflowRunsOn` to the build workflow's
  // `build`/`self-mutation` jobs (it defaults them to ubuntu-latest). Those jobs
  // run the arm64 Docker asset builds (canary/monitoring layer), so pin them to
  // the arm runner too, otherwise `docker run --platform linux/arm64` fails with
  // "exec format error" on x86.
  buildWorkflowOptions: {
    runsOn: [
      "ubuntu-22.04-arm"
    ]
  },
  keywords: [
    'cdk',
    'aws-cdk',
    'cloudwatch',
    'observability',
    'monitoring',
    'resilience',
    'multi-az',
  ],
  gitignore: [
    '*.d.ts',
    '*.js',
    'node_modules/',
    'lib/',
    'coverage/',
    'test-reports/',
    '.cdk.staging',
    'cdk.out',
    '/cdk/bin/',
    '/cdk/obj/',
    '.DS_Store',
    '**/.DS_Store',
    'src/canaries/src/package',
    'src/canaries/src/canary.zip',
    'src/outlier-detection/src/outlier-detection.zip',
    'src/monitoring',
    'tsconfig.tsbuildinfo',
    'package-lock.json',
    '.jsii',
    'tsconfig.json',
    '**/__pycache__',
  ],
  publishToNuget: {
    dotNetNamespace: 'Cdklabs.MultiAZObservability',
    packageId: 'Cdklabs.MultiAZObservability',
  },
  publishToGo: {
    // The repo where the module will be published
    moduleName: 'github.com/cdklabs/cdk-multi-az-observability-go',
    // The name of the package which will become the directory in
    // the repo where the go module files are placed
    packageName: 'multiazobservability',
  },
  publishToPypi: {
    distName: 'cdklabs.multi-az-observability',
    module: 'cdklabs.multi_az_observability',
  },
  publishToMaven: {
    mavenGroupId: 'io.github.cdklabs',
    javaPackage: 'io.github.cdklabs.multiazobservability',
    mavenArtifactId: 'cdk-multi-az-observability',
    mavenServerId: 'central-ossrh',
  },
  jest: true,
  jestOptions: {
    jestConfig: {
      roots: ['<rootDir>/test'],
      testMatch: ['**/*.test.ts'],
    },
  }
});

const pythonVersion = "python3.13";

project.tasks.addTask('build-monitoring-layer', {
  steps: [
    {
      exec: 'rm -rf src/monitoring/src/monitoring',
    },
    {
      exec: 'rm -f src/monitoring/src/monitoring-layer.zip',
    },
    {
      exec: 'mkdir -p src/monitoring/src/monitoring',
    },
    {
      exec: 'mkdir -p lib/monitoring/src',
    },
    {
      exec: `pip3 install aws-embedded-metrics aws-xray-sdk --only-binary=:all: --target src/monitoring/src/monitoring/python/lib/${pythonVersion}/site-packages --platform manylinux2014_aarch64`,
    },
    {
      exec: 'cd src/monitoring/src/monitoring && zip -r ../monitoring-layer.zip .',
    },
    {
      exec: 'cp src/monitoring/src/monitoring-layer.zip lib/monitoring/src/monitoring-layer.zip',
    },
  ],
});

project.tasks.addTask('build-canary-function', {
  steps: [
    {
      exec: 'rm -rf src/canaries/src/package',
    },
    {
      exec: 'rm -rf lib/canaries/src',
    },
    {
      exec: 'rm -f src/canaries/src/canaries.zip',
    },
    {
      exec: 'mkdir -p src/canaries/src/package',
    },
    {
      exec: 'mkdir -p lib/canaries/src',
    },
    {
      exec: `docker run --rm --platform "linux/arm64" --user "0:0" --volume "$PWD/src/canaries/src:/asset-input:delegated" --volume "$PWD/src/canaries/src/package:/asset-output:delegated" --workdir "/asset-input" "public.ecr.aws/sam/build-${pythonVersion}" bash -c "pip install --no-cache --requirement requirements.txt --target /asset-output && cp --archive --update index.py /asset-output"`,
    },
    {
      exec: 'cd src/canaries/src/package && zip -r ../canary.zip .',
    },
    {
      exec: 'cp src/canaries/src/canary.zip lib/canaries/src/canary.zip',
    },
  ],
});

project.tasks.addTask('build-outlier-detection-function', {
  steps: [
    {
      exec: 'mkdir -p lib/outlier-detection/src',
    },
    {
      exec: 'rm -f src/outlier-detection/src/outlier-detection.zip',
    },
    {
      exec: 'zip src/outlier-detection/src/outlier-detection.zip src/outlier-detection/src/index.py',
    },
    {
      exec: 'cp src/outlier-detection/src/outlier-detection.zip lib/outlier-detection/src/outlier-detection.zip',
    },
  ],
});

const buildAssets = project.tasks.addTask('build-assets', {
  steps: [
    {
      exec: 'export DOCKER_DEFAULT_PLATFORM="linux/arm64"',
    },
    {
      spawn: 'build-canary-function',
    },
    {
      spawn: 'build-outlier-detection-function',
    },
    {
      spawn: 'build-monitoring-layer',
    },
    {
      exec: 'rm -rf lib/azmapper/src',
    },
    {
      exec: 'cp -R src/azmapper/src lib/azmapper',
    },
  ],
});

project.tasks.tryFind('compile')?.spawn(buildAssets);
project.tasks.tryFind('post-compile')?.exec(
  'npx --yes awslint ' +
  '-x prefer-ref-interface:@cdklabs/multi-az-observability.AlbTargetGroupMap.applicationLoadBalancer ' +
  '-x prefer-ref-interface:aws-cdk-lib.aws_elasticloadbalancingv2.IApplicationTargetGroup.registerListener.listener ' +
  '-x prefer-ref-interface:aws-cdk-lib.aws_elasticloadbalancingv2.MutualAuthentication.trustStore'
);

// Run Python unit tests for outlier detection as part of the test workflow
project.tasks.tryFind('test')?.exec('python3 -m unittest discover -s test -p "test_*.py" -v');
// The upgrade's own scripts (projenrc/*.py).
project.tasks.tryFind('test')?.exec('python3 -m unittest discover -s projenrc -p "test_*.py"');

// Force js-yaml ^4.3.2 to eliminate a vulnerable transitive dependency, plus the resolutions the weekly upgrade records for advisories no dependency range allows a fix
// for (projenrc/advisories.py): each one a single descriptor ("minimatch@^9.0.4"), so a parent on
// an unaffected major keeps it. Never a bare-name resolution across majors: "minimatch": ">=5.0.1"
// forced minimatch 11 onto dotgitignore (^3, calls minimatch.makeRe, gone in 11) and broke release.
const SECURITY_RESOLUTIONS = 'build/security-resolutions.json';
// The upgrade's records (build/*.json) aren't part of the published package.
project.npmignore?.exclude('/build/');
const recorded: Record<string, { to: string }> = fs.existsSync(SECURITY_RESOLUTIONS)
  ? JSON.parse(fs.readFileSync(SECURITY_RESOLUTIONS, 'utf-8')) : {};
project.package.addField('resolutions', {
  'js-yaml': '^4.3.2',
  ...Object.fromEntries(Object.entries(recorded).map(([k, v]) => [k, v.to])),
});

// The weekly upgrade fixes advisories too: every package to the newest version its parents' ranges
// allow (yarn's '*' doesn't match a scoped name, so '@*/*' too), then the advisories no range allows
// a fix for, resolved to the next major. The upgrade PR's build tests the result before it merges.
const postUpgrade = project.tasks.tryFind('post-upgrade')!;
if (UPGRADE_MAIN.upgradeCdk) {
  postUpgrade.exec(`python3 projenrc/cdk_version.py update --file ${CDK_VERSION_FILE}`, { name: 'cdkVersion to the newest aws-cdk-lib' });
}
if (UPGRADE_MAIN.fixAdvisories) {
  postUpgrade.exec("yarn up -R '*' '@*/*'", { name: 'Every package to the newest version its parents allow' });
  postUpgrade.exec(`python3 projenrc/advisories.py fix --file ${SECURITY_RESOLUTIONS}`, { name: 'Resolve advisories no range allows a fix for' });
}

// Only required for codebuild runner
//project.github
//  ?.tryFindWorkflow('release')
//  ?.file?.patch(JsonPatch.remove('/jobs/release_pypi/steps/1'));

// Only required for codebuild runner
//project.github
//  ?.tryFindWorkflow('release')
//  ?.file?.patch(JsonPatch.add('/jobs/release_maven/steps/2', {"name": 'Install gpg-agent', "run": 'dnf install --assumeyes --allowerasing gnupg2'}));

// Only required for codebuild runner
//project.github
//  ?.tryFindWorkflow('build')
//  ?.file?.patch(JsonPatch.remove('/jobs/package-python/steps/1'));

project.github
  ?.tryFindWorkflow('auto-approve')
  ?.file?.patch(JsonPatch.replace('/jobs/approve/if', "contains(github.event.pull_request.labels.*.name, 'auto-approve') && (github.event.pull_request.user.login == 'cdklabs-automation' || github.event.pull_request.user.login == 'hakenmt' || github.event.pull_request.user.login == 'github-bot' || github.event.pull_request.user.login == 'dependabot[bot]')"));

// Add corepack enable to package jobs in build workflow
const corepackStep = { name: 'Enable corepack', run: 'corepack enable' };
const buildWf = project.github?.tryFindWorkflow('build');
for (const jobName of ['package-js', 'package-java', 'package-python', 'package-dotnet', 'package-go']) {
  buildWf?.file?.patch(JsonPatch.add(`/jobs/${jobName}/steps/0`, corepackStep));
}

// Add corepack enable to release jobs that use yarn
const releaseWf = project.github?.tryFindWorkflow('release');
for (const jobName of ['release_npm', 'release_maven', 'release_pypi', 'release_nuget', 'release_golang', 'release_github']) {
  releaseWf?.file?.patch(JsonPatch.add(`/jobs/${jobName}/steps/0`, corepackStep));
}

project.synth();
