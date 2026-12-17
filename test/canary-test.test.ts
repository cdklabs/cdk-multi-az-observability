// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { CanaryTest } from '../src/canaries/CanaryTest';

// Every rule of every operation invokes one canary function, and Lambda refuses concurrent changes
// to a function's resource policy (409 ResourceConflictException), which CloudFormation does not
// retry: a stack with the permissions side by side failed its deletes with "The function could not
// be updated due to a concurrent update operation".
describe('CanaryTest', () => {
  const stack = new cdk.Stack(new cdk.App(), 'TestStack');
  const fn = new Function(stack, 'Canary', {
    runtime: Runtime.PYTHON_3_13,
    handler: 'index.handler',
    code: Code.fromInline('def handler(event, context):\n  return None\n'),
  });
  const canaryTest = new CanaryTest(stack, 'Ride', {
    function: fn,
    requestCount: 10,
    regionalRequestCount: 10,
    schedule: 'rate(1 minute)',
    operation: {
      operationName: 'Ride',
      path: '/ride',
      httpMethods: ['GET'],
      service: { baseUrl: 'http://www.example.com', availabilityZoneNames: ['us-east-1a', 'us-east-1b', 'us-east-1c'] },
    } as any,
    loadBalancer: { loadBalancerDnsName: 'alb.example.com' } as any,
    azMapper: { availabilityZoneIdFromAvailabilityZoneLetter: (letter: string) => `use1-az${'abc'.indexOf(letter) + 1}` } as any,
  });
  const resources = Template.fromStack(stack).toJSON().Resources as Record<string, any>;
  const keys = ['use1-az1', 'use1-az2', 'use1-az3', cdk.Aws.REGION];
  const idOf = (element: cdk.CfnElement) => stack.getLogicalId(element);

  test('one invoke permission per rule, scoped to that rule, on the canary function', () => {
    expect(Object.keys(canaryTest.invokePermissions)).toEqual(keys);
    for (const key of keys) {
      const permission = resources[idOf(canaryTest.invokePermissions[key])].Properties;
      const rule = canaryTest.timedEventRules[key] as cdk.Resource;
      expect(permission).toEqual({
        Action: 'lambda:InvokeFunction',
        FunctionName: { 'Fn::GetAtt': [idOf(fn.node.defaultChild as cdk.CfnElement), 'Arn'] },
        Principal: 'events.amazonaws.com',
        SourceArn: { 'Fn::GetAtt': [idOf(rule.node.defaultChild as cdk.CfnElement), 'Arn'] },
      });
    }
    // No other permission: the rules' targets add none of their own
    expect(Object.values(resources).filter((r) => r.Type === 'AWS::Lambda::Permission')).toHaveLength(keys.length);
  });

  test('each permission depends on the one before it, so none is created or deleted alongside another', () => {
    const ids = keys.map((key) => idOf(canaryTest.invokePermissions[key]));
    expect(resources[ids[0]].DependsOn).toBeUndefined();
    for (let i = 1; i < ids.length; i++) expect(resources[ids[i]].DependsOn).toEqual([ids[i - 1]]);
  });

  test('each rule still invokes the canary function with its own input', () => {
    for (const key of keys) {
      const rule = resources[idOf((canaryTest.timedEventRules[key] as cdk.Resource).node.defaultChild as cdk.CfnElement)].Properties;
      expect(rule.Targets).toHaveLength(1);
      expect(rule.Targets[0].Arn).toEqual({ 'Fn::GetAtt': [idOf(fn.node.defaultChild as cdk.CfnElement), 'Arn'] });
      // The input is a Fn::Join where it holds tokens (the regional rule's region)
      const input = JSON.stringify(rule.Targets[0].Input);
      if (key === cdk.Aws.REGION) expect(input).toContain('{"Ref":"AWS::Region"}');
      else expect(input).toContain(`\\"faultBoundaryId\\":\\"${key}\\"`);
    }
  });
});
