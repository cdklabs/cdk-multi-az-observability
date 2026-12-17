// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { IRule, IRuleTarget, Rule, RuleTargetInput, Schedule } from 'aws-cdk-lib/aws-events';
import { CfnPermission, IFunction } from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import { CanaryTestProps } from './props/CanaryTestProps';
import { Aws } from 'aws-cdk-lib';

/**
 * Invokes the canary function with a fixed input. Unlike aws-events-targets' LambdaFunction, it
 * adds no Lambda permission: CanaryTest adds them itself, one after another.
 */
function canaryTarget(fn: IFunction, input: RuleTargetInput): IRuleTarget {
  return { bind: () => ({ arn: fn.functionArn, input }) };
}

export class CanaryTest extends Construct {
  timedEventRules: { [key: string]: IRule };

  /**
   * The permission that lets each rule invoke the canary function, by the same key as
   * timedEventRules. Each depends on the one before: every rule of every operation shares one
   * function, and Lambda refuses concurrent changes to a function's resource policy (409
   * ResourceConflictException, "concurrent update operation"), which CloudFormation does not retry.
   */
  invokePermissions: { [key: string]: CfnPermission };

  private lastPermission?: CfnPermission;

  metricNamespace: string;

  constructor(scope: Construct, id: string, props: CanaryTestProps) {
    super(scope, id);
    this.timedEventRules = {};
    this.invokePermissions = {};

    this.metricNamespace = props.operation.canaryMetricDetails
      ? props.operation.canaryMetricDetails.canaryAvailabilityMetricDetails
        .metricNamespace
      : 'canary/metrics';

    props.operation.service.availabilityZoneNames.forEach(
      (availabilityZoneName, index) => {
        let availabilityZoneId: string =
          props.azMapper.availabilityZoneIdFromAvailabilityZoneLetter(
            availabilityZoneName.substring(availabilityZoneName.length - 1),
          );

        let scheme: string = props.operation.service.baseUrl.split(':')[0];
        let url: string =
          scheme +
          '://' +
          availabilityZoneName +
          '.' +
          props.loadBalancer.loadBalancerDnsName +
          props.operation.path;

        let data: { [key: string]: any } = {
          parameters: {
            methods:
              props.httpMethods !== undefined
                ? props.httpMethods
                : props.operation.httpMethods,
            url: url,
            postData: props.postData === undefined ? '' : props.postData,
            headers: props.headers === undefined ? {} : props.headers,
            operation: props.operation.operationName,
            faultBoundaryId: availabilityZoneId,
            faultBoundary: 'az',
            metricNamespace: this.metricNamespace,
            requestCount: props.requestCount,
          },
        };

        this.timedEventRules[availabilityZoneId] = new Rule(
          this,
          'AZ' + index + props.operation.operationName + 'TimedEvent',
          {
            schedule: Schedule.expression(props.schedule),
            enabled: true,
            targets: [canaryTarget(props.function, RuleTargetInput.fromObject(data))],
          },
        );
        this.addInvokePermission(availabilityZoneId, 'AZ' + index + props.operation.operationName, props.function);
      },
    );

    let scheme: string = props.operation.service.baseUrl.split(':')[0];
    let url: string =
      scheme +
      '://' +
      props.loadBalancer.loadBalancerDnsName +
      props.operation.path;

    let data: { [key: string]: any } = {
      parameters: {
        methods:
          props.httpMethods !== undefined
            ? props.httpMethods
            : props.operation.httpMethods,
        url: url,
        postData: props.postData === undefined ? '' : props.postData,
        headers: props.headers === undefined ? {} : props.headers,
        operation: props.operation.operationName,
        faultBoundaryId:Aws.REGION,
        faultBoundary: 'region',
        metricNamespace: this.metricNamespace,
        requestCount: props.regionalRequestCount,
      },
    };

    this.timedEventRules[Aws.REGION] = new Rule(
      this,
      'RegionalTimedEvent',
      {
        schedule: Schedule.expression(props.schedule),
        enabled: true,
        targets: [canaryTarget(props.function, RuleTargetInput.fromObject(data))],
      },
    );
    this.addInvokePermission(Aws.REGION, 'Regional', props.function);
  }

  /** The permission for one rule, after the previous one (created after it, deleted before it). */
  private addInvokePermission(key: string, id: string, fn: IFunction): void {
    const permission = new CfnPermission(this, id + 'InvokePermission', {
      action: 'lambda:InvokeFunction',
      functionName: fn.functionArn,
      principal: 'events.amazonaws.com',
      sourceArn: this.timedEventRules[key].ruleArn,
    });
    if (this.lastPermission) permission.addDependency(this.lastPermission);
    this.lastPermission = permission;
    this.invokePermissions[key] = permission;
  }
}
