山东省志愿投档数据分析、检索与预测系统

https://gaokao.helloworld2024.workers.dev/

1、进入cf中创建名为shandong_volunteer的D1数据库

2、通过命令上传数据库到cf的D1里面

npx wrangler d1 execute shandong_volunteer --remote --file=./init.sql

3、代码部署到cf works里，绑定D1，变量名DB

注：因为2026年山东投档表没有了计划数相关数据，导致2026年相关计划数的功能无效。
