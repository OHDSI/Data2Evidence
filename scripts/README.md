# Shell scripts
- [check-setupdemo-flow.mjs](check-setupdemo-flow.mjs) - check flows for setupdemo
- [check-setupdemohana-flow.mjs](check-setupdemohana-flow.mjs) - check flows for setupdemohana
- [check-hana-demo-data.mjs](check-hana-demo-data.mjs) - check that the HANA demo dataset has data (run by setupdemohana)
- [cli.sh](cli.sh) - shell script for d2e cli
- [cli.ts](cli.ts) - typescript for d2e cli
- [create-cdm-schema.sh](create-cdm-schema.sh) - triggers plugin to create cdm schema and load synpuf data
- [lib.sh](lib.sh) - provides functions: random-password, random-uuid, gen-tls-internal, set-cpu-limit, set-memory-limit
- [lib.ts](lib.ts) - .ts version of `lib.sh`
- [load-demodatabase.mjs](load-demodatabase.mjs) - load demodatabase
- [load-demodataset.mjs](load-demodataset.mjs) - load demodataset
- [get-noproxy.mjs](get-noproxy.mjs) - get docker proxy configuration
- [setupdemo.mjs](setupdemo.mjs) - setup demo database
- [setupdemohana.mjs](setupdemohana.mjs) - setup demo database for hana; the dataset is named "Demo dataset HANA" unless `D2E__HANA_DEMO_DATASET_NAME` is set

# For dev setup
- To compile cli.ts file 
```bash
npm run prepare
```

- To start d2e: 
```bash
npm run local start
# OR 
npm run local -- --pull start # --pull flag: to pull latest docker image
```