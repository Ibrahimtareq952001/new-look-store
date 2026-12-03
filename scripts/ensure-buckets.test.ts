import { publicReadPolicy, s3ConfigFromEnv } from './ensure-buckets';

test('public bucket policy allows anonymous object reads only', () => {
  const policy = JSON.parse(publicReadPolicy('public'));
  expect(policy.Statement).toEqual([
    {
      Effect: 'Allow',
      Principal: '*',
      Action: 's3:GetObject',
      Resource: 'arn:aws:s3:::public/*',
    },
  ]);
});

test('reads S3 settings from env, with local defaults', () => {
  expect(s3ConfigFromEnv({})).toEqual({
    endpoint: 'http://localhost:8333',
    region: 'us-east-1',
    accessKey: 'newlook',
    secretKey: 'newlook-secret',
    originalsBucket: 'originals',
    publicBucket: 'public',
  });
  expect(s3ConfigFromEnv({ S3_ENDPOINT: 'http://s3:8333', S3_BUCKET_PUBLIC: 'pub' })).toMatchObject({
    endpoint: 'http://s3:8333',
    publicBucket: 'pub',
  });
});
