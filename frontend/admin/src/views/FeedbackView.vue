<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { ElMessage } from 'element-plus';
import { PureTable } from '@pureadmin/table';
import { administration } from '../api.js';
import { formatDate } from '../format.js';
const rows=ref([]), total=ref(0), page=ref(1), pageSize=ref(10), status=ref(''), keyword=ref(''), loading=ref(false), error=ref('');
const selected=ref(null), saving=ref(false), formError=ref(''), draftStatus=ref(0), note=ref('');
const statusNames=['待处理','处理中','已解决'];
let request;
const columns=[{label:'提交人',slot:'user',minWidth:150},{label:'反馈内容',prop:'content',minWidth:300,showOverflowTooltip:true},
    {label:'客户端',prop:'clientVersion',width:110},{label:'状态',slot:'status',width:100},
    {label:'提交时间',prop:'createdAt',formatter:row=>formatDate(row.createdAt),minWidth:180},{label:'操作',slot:'actions',width:90,fixed:'right'}];
async function load(){
    request?.abort();const controller=new AbortController();request=controller;loading.value=true;error.value='';
    try { const result=await administration.feedback({pageNumber:page.value,pageSize:pageSize.value,...(status.value!==''?{status:status.value}:{}),keyword:keyword.value},controller.signal);
        if(!controller.signal.aborted){rows.value=result.items;total.value=result.totalCount;} }
    catch(failure){if(!controller.signal.aborted)error.value=failure.message;}
    finally{if(request===controller)loading.value=false;}
}
function edit(row){selected.value=row;draftStatus.value=row.status;note.value=row.adminNote;formError.value='';}
async function save(){if(saving.value||!selected.value)return;saving.value=true;formError.value='';
    try {await administration.handleFeedback(selected.value.id,{status:draftStatus.value,adminNote:note.value,revision:selected.value.revision});selected.value=null;ElMessage.success('处理结果已保存');await load();}
    catch(failure){formError.value=failure.message;}finally{saving.value=false;}}
function search(){page.value=1;load();}
onMounted(load);onBeforeUnmount(()=>request?.abort());
</script>
<template>
    <section class="panel">
        <div class="panel-heading"><div><h2>意见反馈</h2><p>查看用户提交的问题与建议，记录处理结果。</p></div></div>
        <el-form inline @submit.prevent="search"><el-form-item label="提交人"><el-input v-model="keyword" placeholder="用户名或昵称" clearable maxlength="100" /></el-form-item><el-form-item label="状态"><el-select v-model="status" style="width:130px"><el-option label="全部" value="" /><el-option v-for="(name,index) in statusNames" :key="index" :label="name" :value="index" /></el-select></el-form-item><el-form-item><el-button type="primary" @click="search">查询</el-button><el-button @click="keyword='';status='';search()">重置</el-button></el-form-item></el-form>
        <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />
        <PureTable v-loading="loading" :data="rows" :columns="columns" row-key="id" empty-text="暂无反馈">
            <template #user="{row}"><span>{{ row.nickname || row.username }}</span><small style="display:block;color:var(--el-text-color-secondary)">{{ row.username }}</small></template>
            <template #status="{row}"><el-tag :type="row.status===2?'success':row.status===1?'warning':'info'">{{ statusNames[row.status] }}</el-tag></template>
            <template #actions="{row}"><el-button link type="primary" @click="edit(row)">查看处理</el-button></template>
        </PureTable>
        <div class="pagination-wrap"><el-pagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[10,20,50,100]" :total="total" layout="total, sizes, prev, pager, next" @current-change="load" @size-change="page=1;load()" /></div>
        <el-dialog :model-value="!!selected" title="处理反馈" width="min(640px, calc(100vw - 32px))" :close-on-click-modal="!saving" :close-on-press-escape="!saving" :show-close="!saving" @close="selected=null">
            <template v-if="selected"><p>{{ selected.nickname || selected.username }} · {{ formatDate(selected.createdAt) }}</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">{{ selected.content }}</p><el-form label-position="top"><el-form-item label="处理状态"><el-select v-model="draftStatus" :disabled="saving"><el-option v-for="(name,index) in statusNames" :key="index" :label="name" :value="index" /></el-select></el-form-item><el-form-item label="处理说明（管理员内部备注）"><el-input v-model="note" type="textarea" :rows="4" maxlength="1000" show-word-limit :disabled="saving" /></el-form-item></el-form><el-alert v-if="formError" :title="formError" type="error" :closable="false" /><el-button type="primary" :loading="saving" @click="save">保存处理结果</el-button></template>
        </el-dialog>
    </section>
</template>
